import Foundation
import Network

/// Lightweight Passive FTP server built with Network.framework so
/// Canon EOS R6 Mark II can connect and push JPEGs directly to iPhone.
/// Supports USER, PASS, SYST, FEAT, TYPE, PWD, CWD, MKD, NOOP, PASV, EPSV, STOR, QUIT.
final class FTPIngestServer {
    var onStatusChange: ((String) -> Void)?
    var onFileReceived: ((URL, String) -> Void)?

    private var controlListener: NWListener?
    private let queue = DispatchQueue(label: "com.pimaxstudio.ftp", qos: .userInitiated)
    private let cacheDir: URL
    private var sessions: [ObjectIdentifier: FTPSession] = [:]

    init(cacheDir: URL) {
        self.cacheDir = cacheDir
        try? FileManager.default.createDirectory(at: cacheDir, withIntermediateDirectories: true)
    }

    func start(port: UInt16 = 2121) {
        guard controlListener == nil else { return }
        do {
            let params = NWParameters.tcp
            params.allowLocalEndpointReuse = true
            let listener = try NWListener(using: params, on: NWEndpoint.Port(rawValue: port)!)
            listener.service = NWListener.Service(name: "PimaxStudio", type: "_ftp._tcp")
            listener.stateUpdateHandler = { [weak self] state in
                guard let self else { return }
                switch state {
                case .ready:
                    let ip = Self.localIPv4Address() ?? "172.20.10.1"
                    self.onStatusChange?("FTP sẵn sàng: \(ip) : \(port)")
                case .failed(let err):
                    self.onStatusChange?("Lỗi FTP: \(err.localizedDescription)")
                default:
                    break
                }
            }
            listener.newConnectionHandler = { [weak self] conn in
                self?.accept(conn)
            }
            listener.start(queue: queue)
            controlListener = listener
        } catch {
            onStatusChange?("Không mở được cổng FTP \(port): \(error.localizedDescription)")
        }
    }

    private func accept(_ conn: NWConnection) {
        let session = FTPSession(
            control: conn,
            cacheDir: cacheDir,
            queue: queue,
            onFileReceived: { [weak self] url, name in
                self?.onFileReceived?(url, name)
            },
            onLog: { [weak self] msg in
                self?.onStatusChange?(msg)
            },
            onClose: { [weak self] id in
                self?.sessions.removeValue(forKey: id)
            }
        )
        sessions[ObjectIdentifier(session)] = session
        session.start()
    }

    /// Returns the active IPv4 address (prefers Personal Hotspot bridge100, then Wi-Fi en0).
    static func localIPv4Address() -> String? {
        var addrList: UnsafeMutablePointer<ifaddrs>?
        guard getifaddrs(&addrList) == 0, let first = addrList else { return nil }
        defer { freeifaddrs(addrList) }

        var fallback: String?
        var bridgeIP: String?
        var wifiIP: String?

        var ptr: UnsafeMutablePointer<ifaddrs>? = first
        while let current = ptr {
            let iface = current.pointee
            let addrFamily = iface.ifa_addr.pointee.sa_family
            if addrFamily == UInt8(AF_INET) {
                let name = String(cString: iface.ifa_name)
                var hostname = [CChar](repeating: 0, count: Int(NI_MAXHOST))
                getnameinfo(
                    iface.ifa_addr,
                    socklen_t(iface.ifa_addr.pointee.sa_len),
                    &hostname,
                    socklen_t(hostname.count),
                    nil,
                    0,
                    NI_NUMERICHOST
                )
                let ip = String(cString: hostname)
                if ip != "127.0.0.1" {
                    if name.hasPrefix("bridge") {
                        bridgeIP = ip
                    } else if name == "en0" {
                        wifiIP = ip
                    } else if fallback == nil {
                        fallback = ip
                    }
                }
            }
            ptr = current.pointee.ifa_next
        }
        return bridgeIP ?? wifiIP ?? fallback
    }
}

private final class FTPSession {
    private let control: NWConnection
    private let cacheDir: URL
    private let queue: DispatchQueue
    private let onFileReceived: (URL, String) -> Void
    private let onLog: (String) -> Void
    private let onClose: (ObjectIdentifier) -> Void

    private var lineBuffer = Data()
    private var dataListener: NWListener?
    private var dataConn: NWConnection?
    private var pendingFileName: String?
    private var fileHandle: FileHandle?
    private var fileURL: URL?
    private var pendingStor = false
    private var isClosing = false

    init(
        control: NWConnection,
        cacheDir: URL,
        queue: DispatchQueue,
        onFileReceived: @escaping (URL, String) -> Void,
        onLog: @escaping (String) -> Void,
        onClose: @escaping (ObjectIdentifier) -> Void
    ) {
        self.control = control
        self.cacheDir = cacheDir
        self.queue = queue
        self.onFileReceived = onFileReceived
        self.onLog = onLog
        self.onClose = onClose
    }

    func start() {
        control.stateUpdateHandler = { [weak self] state in
            if case .failed = state { self?.cleanup() }
            if case .cancelled = state { self?.cleanup() }
        }
        control.start(queue: queue)
        onLog("Canon R6 II đã kết nối FTP")
        send("220 Pimax Studio FTP Ready")
        readNext()
    }

    private func send(_ line: String) {
        let data = Data((line + "\r\n").utf8)
        control.send(content: data, completion: .contentProcessed { _ in })
    }

    private func readNext() {
        control.receive(minimumIncompleteLength: 1, maximumLength: 4096) { [weak self] data, _, isComplete, error in
            guard let self else { return }
            if let data, !data.isEmpty {
                self.lineBuffer.append(data)
                while let range = self.lineBuffer.range(of: Data([0x0A])) {
                    let lineData = self.lineBuffer.subdata(in: 0..<range.lowerBound)
                    self.lineBuffer.removeSubrange(0..<range.upperBound)
                    if let raw = String(data: lineData, encoding: .utf8) {
                        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
                        if !trimmed.isEmpty {
                            self.handle(commandLine: trimmed)
                        }
                    }
                }
            }
            if isComplete || error != nil {
                self.cleanup()
                return
            }
            self.readNext()
        }
    }

    private func handle(commandLine: String) {
        let parts = commandLine.split(separator: " ", maxSplits: 1, omittingEmptySubsequences: true)
        guard let cmdSub = parts.first else { return }
        let cmd = cmdSub.uppercased()
        let arg = parts.count > 1 ? String(parts[1]) : ""

        switch cmd {
        case "USER":
            send("331 User name okay, need password.")
        case "PASS":
            send("230 User logged in, proceed.")
        case "SYST":
            send("215 UNIX Type: L8")
        case "FEAT":
            send("211-Features:\r\n PASV\r\n EPSV\r\n UTF8\r\n211 End")
        case "OPTS", "NOOP", "ALLO", "TYPE":
            send("200 OK")
        case "PWD", "XPWD":
            send("257 \"/\" is current directory.")
        case "CWD", "CDUP":
            send("250 Directory changed.")
        case "MKD", "XMKD":
            send("257 \"\(arg)\" created.")
        case "SIZE":
            send("550 File not found.")
        case "PASV":
            openPassive(extended: false)
        case "EPSV":
            openPassive(extended: true)
        case "STOR":
            beginStore(rawName: arg)
        case "QUIT":
            send("221 Goodbye.")
            cleanup()
        default:
            send("200 OK")
        }
    }

    private func openPassive(extended: Bool) {
        closeData()
        do {
            let params = NWParameters.tcp
            params.allowLocalEndpointReuse = true
            let listener = try NWListener(using: params, on: .any)
            listener.stateUpdateHandler = { [weak self] state in
                guard let self else { return }
                if case .ready = state, let port = listener.port?.rawValue {
                    if extended {
                        self.send("229 Entering Extended Passive Mode (|||\(port)|)")
                    } else {
                        let ip = FTPIngestServer.localIPv4Address() ?? "172.20.10.1"
                        let octets = ip.split(separator: ".").map(String.init)
                        let p1 = port / 256
                        let p2 = port % 256
                        if octets.count == 4 {
                            self.send("227 Entering Passive Mode (\(octets[0]),\(octets[1]),\(octets[2]),\(octets[3]),\(p1),\(p2)).")
                        } else {
                            self.send("227 Entering Passive Mode (172,20,10,1,\(p1),\(p2)).")
                        }
                    }
                }
            }
            listener.newConnectionHandler = { [weak self] conn in
                guard let self else { return }
                self.dataConn = conn
                conn.start(queue: self.queue)
                if self.pendingStor {
                    self.startReceivingFileData(on: conn)
                }
            }
            listener.start(queue: queue)
            dataListener = listener
        } catch {
            send("425 Can't open data connection.")
        }
    }

    private func beginStore(rawName: String) {
        let safeName = URL(fileURLWithPath: rawName).lastPathComponent
        let destName = safeName.isEmpty ? "IMG_\(Int(Date().timeIntervalSince1970)).JPG" : safeName
        let url = cacheDir.appendingPathComponent(destName)
        FileManager.default.createFile(atPath: url.path, contents: nil)
        fileHandle = try? FileHandle(forWritingTo: url)
        fileURL = url
        pendingFileName = destName
        pendingStor = true
        send("150 Opening binary mode data connection for \(destName).")

        if let conn = dataConn {
            startReceivingFileData(on: conn)
        }
    }

    private func startReceivingFileData(on conn: NWConnection) {
        pendingStor = false
        conn.receive(minimumIncompleteLength: 1, maximumLength: 65_536) { [weak self] data, _, isComplete, error in
            guard let self else { return }
            if let data, !data.isEmpty {
                self.fileHandle?.write(data)
            }
            if isComplete || error != nil {
                try? self.fileHandle?.close()
                self.fileHandle = nil
                self.closeData()
                if let url = self.fileURL, let name = self.pendingFileName {
                    self.send("226 Transfer complete.")
                    self.onLog("Đã nhận ảnh: \(name)")
                    self.onFileReceived(url, name)
                } else {
                    self.send("451 Transfer aborted.")
                }
                self.fileURL = nil
                self.pendingFileName = nil
                return
            }
            self.startReceivingFileData(on: conn)
        }
    }

    private func closeData() {
        dataConn?.cancel()
        dataConn = nil
        dataListener?.cancel()
        dataListener = nil
    }

    private func cleanup() {
        guard !isClosing else { return }
        isClosing = true
        try? fileHandle?.close()
        fileHandle = nil
        closeData()
        control.cancel()
        onClose(ObjectIdentifier(self))
    }
}
