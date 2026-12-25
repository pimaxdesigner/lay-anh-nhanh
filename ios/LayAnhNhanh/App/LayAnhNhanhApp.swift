import SwiftUI
import UIKit

@main
struct LayAnhNhanhApp: App {
    @StateObject private var appState = AppState()

    init() {
        // Keep screen awake during active event sharing so camera ingest & Hotspot stay alive.
        UIApplication.shared.isIdleTimerDisabled = true
    }

    var body: some Scene {
        WindowGroup {
            ContentView()
                .environmentObject(appState)
                .preferredColorScheme(.dark)
        }
    }
}

struct SharedPhoto: Identifiable, Hashable {
    let id: String
    let name: String
    let fileURL: URL
    let capturedAt: Date
}

struct StudioBranding {
    var studioName: String = "Pimax Studio"
    var phone: String = "0963 594 519"
    var phoneRaw: String = "0963594519"
    var sessionTitle: String = "Khoảnh khắc của bạn"
    var sessionLabel: String = "Phiên chia sẻ nhanh"
}

@MainActor
final class AppState: ObservableObject {
    @Published var branding = StudioBranding()
    @Published var cameraConnected = false
    @Published var cameraStatusText = "Chưa kết nối Canon R6 II"
    @Published var connectionMode: String = "USB-C / Wi-Fi"
    @Published var cameraPhotos: [SharedPhoto] = []
    @Published var selectedPhotoIDs: Set<String> = []
    @Published var activeSessionCode: String = ""
    @Published var useCloudShare: Bool = true
    @Published var cloudBaseURL: String = "https://pimax-share.example.com"
    @Published var hotspotSSID: String = ""
    @Published var hotspotPassword: String = ""
    @Published var localServerPort: UInt16 = 8080

    let ingestManager = CameraIngestManager()
    let localServer = GalleryHTTPServer()

    init() {
        ingestManager.onStatusChange = { [weak self] connected, text in
            Task { @MainActor in
                self?.cameraConnected = connected
                self?.cameraStatusText = text
            }
        }
        ingestManager.onPhotoAdded = { [weak self] photo in
            Task { @MainActor in
                guard let self else { return }
                if !self.cameraPhotos.contains(where: { $0.id == photo.id }) {
                    self.cameraPhotos.insert(photo, at: 0)
                }
            }
        }
    }

    func connectCameraOneTap() {
        ingestManager.startUSBBrowser()
        ingestManager.startFTPListener(port: 2121)
        localServer.start(port: localServerPort, stateProvider: { [weak self] in
            guard let self else { return ([], StudioBranding()) }
            let selected = self.cameraPhotos.filter { self.selectedPhotoIDs.contains($0.id) }
            return (selected.isEmpty ? self.cameraPhotos : selected, self.branding)
        })
    }

    func createQuickQRSession() {
        let code = String(UUID().uuidString.prefix(6)).uppercased()
        activeSessionCode = code
    }

    func selectRecent(minutes: Int) {
        let cutoff = Date().addingTimeInterval(-Double(minutes * 60))
        selectedPhotoIDs = Set(cameraPhotos.filter { $0.capturedAt >= cutoff }.map(\.id))
    }

    var shareURLString: String {
        let code = activeSessionCode.isEmpty ? "DEMO" : activeSessionCode
        if useCloudShare && !cloudBaseURL.isEmpty {
            return "\(cloudBaseURL)/s/\(code)"
        }
        return "http://172.20.10.1:\(localServerPort)/s/\(code)"
    }
}
