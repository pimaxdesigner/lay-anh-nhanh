import Foundation
import Network

/// Embedded HTTP server serving the bundled iOS Liquid Glass web gallery
/// and LUT files for offline Personal Hotspot fallback mode.
final class GalleryHTTPServer {
    private var listener: NWListener?
    private var stateProvider: (() -> ([SharedPhoto], StudioBranding))?

    func start(port: UInt16 = 8080, stateProvider: @escaping () -> ([SharedPhoto], StudioBranding)) {
        self.stateProvider = stateProvider
        guard listener == nil else { return }
        do {
            let listener = try NWListener(using: .tcp, on: NWEndpoint.Port(rawValue: port)!)
            listener.newConnectionHandler = { [weak self] conn in
                conn.start(queue: .global(qos: .userInitiated))
                self?.receiveRequest(conn)
            }
            listener.start(queue: .global(qos: .userInitiated))
            self.listener = listener
        } catch {
            print("HTTP server failed: \(error)")
        }
    }

    private func receiveRequest(_ conn: NWConnection) {
        conn.receive(minimumIncompleteLength: 1, maximumLength: 16_384) { [weak self] data, _, _, _ in
            guard let self, let data, let raw = String(data: data, encoding: .utf8) else {
                conn.cancel()
                return
            }
            let firstLine = raw.components(separatedBy: "\r\n").first ?? ""
            let parts = firstLine.components(separatedBy: " ")
            let path = parts.count > 1 ? parts[1].components(separatedBy: "?").first ?? "/" : "/"
            self.route(path: path, on: conn)
        }
    }

    private func route(path: String, on conn: NWConnection) {
        let (photos, branding) = stateProvider?() ?? ([], StudioBranding())

        if path == "/api/branding" {
            let dict: [String: String] = [
                "studioName": branding.studioName,
                "phone": branding.phone,
                "phoneRaw": branding.phoneRaw,
                "sessionTitle": branding.sessionTitle,
                "sessionLabel": branding.sessionLabel,
                "eyebrow": "CANON EOS R6 MARK II • LẤY ẢNH TỨC THÌ"
            ]
            if let json = try? JSONSerialization.data(withJSONObject: dict) {
                send(conn, status: "200 OK", contentType: "application/json; charset=utf-8", body: json)
                return
            }
        }

        if path == "/api/photos" {
            let fmt = DateFormatter()
            fmt.dateFormat = "HH:mm"
            let arr: [[String: String]] = photos.map {
                [
                    "id": $0.id,
                    "name": $0.name,
                    "capturedAt": fmt.string(from: $0.capturedAt),
                    "thumbUrl": "/media/\($0.name)",
                    "fullUrl": "/media/\($0.name)"
                ]
            }
            if let json = try? JSONSerialization.data(withJSONObject: arr) {
                send(conn, status: "200 OK", contentType: "application/json; charset=utf-8", body: json)
                return
            }
        }

        if path.hasPrefix("/media/") {
            let name = String(path.dropFirst("/media/".count))
            if let photo = photos.first(where: { $0.name == name }),
               let bytes = try? Data(contentsOf: photo.fileURL) {
                send(conn, status: "200 OK", contentType: "image/jpeg", body: bytes)
                return
            }
        }

        // Static web-gallery assets
        let cleanRel = (path == "/" || path.hasPrefix("/s/")) ? "index.html" : String(path.dropFirst())
        if let resURL = Bundle.main.url(forResource: cleanRel, withExtension: nil, subdirectory: "web-gallery"),
           let body = try? Data(contentsOf: resURL) {
            send(conn, status: "200 OK", contentType: mimeType(for: cleanRel), body: body)
            return
        }

        send(conn, status: "404 Not Found", contentType: "text/plain", body: Data("Not found".utf8))
    }

    private func send(_ conn: NWConnection, status: String, contentType: String, body: Data) {
        var header = "HTTP/1.1 \(status)\r\n"
        header += "Content-Type: \(contentType)\r\n"
        header += "Content-Length: \(body.count)\r\n"
        header += "Connection: close\r\n\r\n"
        var payload = Data(header.utf8)
        payload.append(body)
        conn.send(content: payload, completion: .contentProcessed { _ in
            conn.cancel()
        })
    }

    private func mimeType(for path: String) -> String {
        if path.hasSuffix(".html") { return "text/html; charset=utf-8" }
        if path.hasSuffix(".css") { return "text/css; charset=utf-8" }
        if path.hasSuffix(".js") { return "application/javascript; charset=utf-8" }
        if path.hasSuffix(".cube") { return "text/plain; charset=utf-8" }
        return "application/octet-stream"
    }
}
