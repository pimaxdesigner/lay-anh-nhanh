import Foundation
import ImageCaptureCore
import Network

/// Handles one-tap Canon EOS R6 Mark II connection via USB-C (ImageCaptureCore)
/// and local Wi-Fi FTP passive listener (port 2121).
final class CameraIngestManager: NSObject, ICDeviceBrowserDelegate, ICCameraDeviceDelegate, ICCameraDeviceDownloadDelegate {
    var onStatusChange: ((Bool, String) -> Void)?
    var onPhotoAdded: ((SharedPhoto) -> Void)?

    private var deviceBrowser: ICDeviceBrowser?
    private var activeCamera: ICCameraDevice?
    private var ftpListener: NWListener?

    private lazy var cacheDir: URL = {
        let dir = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("PimaxCameraCache", isDirectory: true)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        return dir
    }()

    func startUSBBrowser() {
        if deviceBrowser == nil {
            let browser = ICDeviceBrowser()
            browser.delegate = self
            browser.browsedDeviceTypeMask = ICDeviceTypeMask(
                rawValue: ICDeviceTypeMask.camera.rawValue | ICDeviceLocationTypeMask.local.rawValue
            )!
            deviceBrowser = browser
        }
        deviceBrowser?.start()
        onStatusChange?(false, "Đang tìm Canon R6 II (USB-C / Wi-Fi)…")
    }

    func startFTPListener(port: UInt16 = 2121) {
        guard ftpListener == nil else { return }
        do {
            let listener = try NWListener(using: .tcp, on: NWEndpoint.Port(rawValue: port)!)
            listener.stateUpdateHandler = { [weak self] state in
                if case .ready = state {
                    self?.onStatusChange?(self?.activeCamera != nil, "Sẵn sàng nhận ảnh FTP cổng \(port)")
                }
            }
            listener.newConnectionHandler = { conn in
                // Full passive FTP session handling (USER/PASS/PASV/STOR) plugs in here.
                conn.start(queue: .global(qos: .userInitiated))
                let greeting = Data("220 Pimax Studio LayAnhNhanh FTP Ready\r\n".utf8)
                conn.send(content: greeting, completion: .contentProcessed { _ in })
            }
            listener.start(queue: .global(qos: .userInitiated))
            ftpListener = listener
        } catch {
            onStatusChange?(false, "Không mở được FTP: \(error.localizedDescription)")
        }
    }

    // MARK: - ICDeviceBrowserDelegate

    func deviceBrowser(_ browser: ICDeviceBrowser, didAdd device: ICDevice, moreComing: Bool) {
        guard let camera = device as? ICCameraDevice else { return }
        activeCamera = camera
        camera.delegate = self
        camera.requestOpenSession()
        onStatusChange?(true, "Đã kết nối: \(camera.name ?? "Canon EOS R6 II")")
    }

    func deviceBrowser(_ browser: ICDeviceBrowser, didRemove device: ICDevice, moreGoing: Bool) {
        if device == activeCamera {
            activeCamera = nil
            onStatusChange?(false, "Đã ngắt kết nối máy ảnh")
        }
    }

    // MARK: - ICCameraDeviceDelegate

    func didRemove(_ device: ICDevice) {}
    func device(_ device: ICDevice, didOpenSessionWithError error: Error?) {
        if let error {
            onStatusChange?(false, "Lỗi mở phiên máy ảnh: \(error.localizedDescription)")
        }
    }
    func device(_ device: ICDevice, didCloseSessionWithError error: Error?) {}

    func cameraDevice(_ camera: ICCameraDevice, didAdd items: [ICCameraItem]) {
        for item in items {
            guard let file = item as? ICCameraFile else { continue }
            let name = file.name ?? "IMG.JPG"
            // Prefer JPEG for instant sharing; RAW stays safe on Card Slot 1.
            guard name.uppercased().hasSuffix(".JPG") || name.uppercased().hasSuffix(".JPEG") else { continue }

            camera.requestDownloadFile(
                file,
                options: [
                    .downloadsDirectoryURL: cacheDir,
                    .overwrite: true,
                    .saveAsFilename: name
                ],
                downloadDelegate: self,
                didDownloadSelector: #selector(didDownloadFile(_:error:options:contextInfo:)),
                contextInfo: nil
            )
        }
    }

    func cameraDevice(_ camera: ICCameraDevice, didRemove items: [ICCameraItem]) {}
    func cameraDevice(_ camera: ICCameraDevice, didRenameItems items: [ICCameraItem]) {}
    func cameraDevice(_ camera: ICCameraDevice, didReceiveThumbnail thumbnail: CGImage?, for item: ICCameraItem, error: (any Error)?) {}
    func cameraDevice(_ camera: ICCameraDevice, didReceiveMetadata metadata: [AnyHashable: Any]?, for item: ICCameraItem, error: (any Error)?) {}
    func cameraDevice(_ camera: ICCameraDevice, didReceivePTPEvent eventData: Data) {}
    func cameraDeviceDidChangeCapability(_ camera: ICCameraDevice) {}
    func cameraDeviceDidEnableAccessRestriction(_ device: ICDevice) {}
    func cameraDeviceDidRemoveAccessRestriction(_ device: ICDevice) {}
    func deviceDidBecomeReady(withCompleteContentCatalog device: ICCameraDevice) {}

    // MARK: - ICCameraDeviceDownloadDelegate

    @objc func didDownloadFile(_ file: ICCameraFile, error: (any Error)?, options: [String: Any], contextInfo: UnsafeMutableRawPointer?) {
        guard error == nil, let name = file.name else { return }
        let url = cacheDir.appendingPathComponent(name)
        let photo = SharedPhoto(
            id: name.replacingOccurrences(of: ".JPG", with: "", options: .caseInsensitive),
            name: name,
            fileURL: url,
            capturedAt: file.creationDate ?? Date()
        )
        onPhotoAdded?(photo)
    }
}
