import SwiftUI
import CoreImage.CIFilterBuiltins

struct ContentView: View {
    @EnvironmentObject var appState: AppState
    @State private var showQRSheet = false

    var body: some View {
        NavigationStack {
            ZStack {
                LinearGradient(
                    colors: [Color(red: 0.08, green: 0.07, blue: 0.09), Color(red: 0.14, green: 0.10, blue: 0.08)],
                    startPoint: .topLeading,
                    endPoint: .bottomTrailing
                )
                .ignoresSafeArea()

                ScrollView {
                    VStack(spacing: 16) {
                        // Studio Header
                        HStack(spacing: 12) {
                            ZStack {
                                Circle()
                                    .fill(LinearGradient(colors: [Color(red: 0.98, green: 0.89, blue: 0.74), Color(red: 0.88, green: 0.67, blue: 0.40)], startPoint: .topLeading, endPoint: .bottomTrailing))
                                Text("P").font(.title2.bold()).foregroundColor(.black)
                            }
                            .frame(width: 48, height: 48)

                            VStack(alignment: .leading, spacing: 2) {
                                Text(appState.branding.studioName).font(.headline)
                                Text("Hotline / Zalo: \(appState.branding.phone)")
                                    .font(.caption)
                                    .foregroundStyle(.secondary)
                            }
                            Spacer()
                            Circle()
                                .fill(appState.cameraConnected ? Color.green : Color.orange)
                                .frame(width: 10, height: 10)
                        }
                        .padding()
                        .background(.ultraThinMaterial, in: RoundedRectangle(cornerRadius: 24))

                        // 1-Tap Connect Canon R6 II Card
                        VStack(alignment: .leading, spacing: 12) {
                            Text("Canon EOS R6 Mark II").font(.title3.bold())
                            Text(appState.cameraStatusText)
                                .font(.subheadline)
                                .foregroundStyle(.secondary)

                            Button {
                                appState.connectCameraOneTap()
                            } label: {
                                Label(
                                    appState.cameraConnected ? "Đã kết nối • Đang đồng bộ" : "Kết nối 1 chạm với máy ảnh",
                                    systemImage: appState.cameraConnected ? "checkmark.circle.fill" : "camera.fill"
                                )
                                .font(.headline)
                                .frame(maxWidth: .infinity, minHeight: 52)
                                .background(
                                    LinearGradient(colors: [Color(red: 0.98, green: 0.89, blue: 0.74), Color(red: 0.88, green: 0.67, blue: 0.40)], startPoint: .topLeading, endPoint: .bottomTrailing),
                                    in: Capsule()
                                )
                                .foregroundColor(.black)
                            }
                        }
                        .padding()
                        .background(.ultraThinMaterial, in: RoundedRectangle(cornerRadius: 24))

                        // Quick Filter (select personal photos only, not entire wedding)
                        VStack(alignment: .leading, spacing: 10) {
                            Text("Chọn nhanh ảnh của khách").font(.headline)
                            HStack(spacing: 8) {
                                Button("5 phút qua") { appState.selectRecent(minutes: 5) }
                                    .buttonStyle(.bordered)
                                Button("15 phút qua") { appState.selectRecent(minutes: 15) }
                                    .buttonStyle(.bordered)
                                Button("Bỏ chọn") { appState.selectedPhotoIDs.removeAll() }
                                    .buttonStyle(.bordered)
                            }
                            Text("Đã chọn \(appState.selectedPhotoIDs.count) / \(appState.cameraPhotos.count) ảnh")
                                .font(.caption)
                                .foregroundStyle(.secondary)
                        }
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding()
                        .background(.ultraThinMaterial, in: RoundedRectangle(cornerRadius: 24))

                        // Mode Toggle: Cloud 1-QR vs Offline Hotspot Fallback
                        Toggle(isOn: $appState.useCloudShare) {
                            VStack(alignment: .leading) {
                                Text("Chia sẻ 1 mã QR qua 4G/5G")
                                    .font(.headline)
                                Text("Khách không cần nhập mật khẩu Wi-Fi")
                                    .font(.caption)
                                    .foregroundStyle(.secondary)
                            }
                        }
                        .padding()
                        .background(.ultraThinMaterial, in: RoundedRectangle(cornerRadius: 24))

                        // Big Show QR Button
                        Button {
                            appState.createQuickQRSession()
                            showQRSheet = true
                        } label: {
                            Label("Tạo & Hiện mã QR cho khách", systemImage: "qrcode")
                                .font(.headline)
                                .frame(maxWidth: .infinity, minHeight: 56)
                                .background(Color.white.opacity(0.16), in: Capsule())
                                .overlay(Capsule().stroke(Color.white.opacity(0.28), lineWidth: 1))
                        }
                    }
                    .padding()
                }
            }
            .navigationTitle("Lấy Ảnh Nhanh")
            .sheet(isPresented: $showQRSheet) {
                QRDisplaySheet(urlString: appState.shareURLString, studioName: appState.branding.studioName, phone: appState.branding.phone)
            }
        }
    }
}

struct QRDisplaySheet: View {
    let urlString: String
    let studioName: String
    let phone: String
    @Environment(\.dismiss) private var dismiss

    private let context = CIContext()
    private let filter = CIFilter.qrCodeGenerator()

    var body: some View {
        VStack(spacing: 18) {
            Text(studioName).font(.title2.bold())
            Text("Khách mở Camera điện thoại quét mã bên dưới")
                .font(.subheadline)
                .foregroundStyle(.secondary)
                .multilineTextAlignment(.center)

            if let img = generateQRCode(from: urlString) {
                Image(uiImage: img)
                    .interpolation(.none)
                    .resizable()
                    .scaledToFit()
                    .frame(width: 240, height: 240)
                    .padding(18)
                    .background(Color.white, in: RoundedRectangle(cornerRadius: 24))
            }

            Text(urlString)
                .font(.caption.monospaced())
                .foregroundStyle(.secondary)
                .lineLimit(2)

            Text("Zalo / Hotline: \(phone)")
                .font(.footnote.weight(.semibold))

            Button("Đóng mã QR") { dismiss() }
                .buttonStyle(.borderedProminent)
        }
        .padding(28)
        .presentationDetents([.medium, .large])
    }

    private func generateQRCode(from string: String) -> UIImage? {
        filter.message = Data(string.utf8)
        filter.correctionLevel = "M"
        guard let outputImage = filter.outputImage else { return nil }
        let scaled = outputImage.transformed(by: CGAffineTransform(scaleX: 10, y: 10))
        guard let cgImage = context.createCGImage(scaled, from: scaled.extent) else { return nil }
        return UIImage(cgImage: cgImage)
    }
}
