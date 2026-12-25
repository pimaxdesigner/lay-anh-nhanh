# Hướng Dẫn Cấu Hình Canon EOS R6 Mark II & Cài App Từ Windows

## 1. Cấu hình Canon EOS R6 Mark II (làm 1 lần duy nhất)

### A. Tách thẻ nhớ để lấy ảnh siêu nhanh
- Vào menu **Record func+card/folder sel.** (màu vàng/đỏ).
- Chọn **Rec. separately**:
  - **Khe 1 (Slot 1):** `RAW` (CR3 — bản gốc an toàn để hậu kỳ).
  - **Khe 2 (Slot 2):** `JPEG M` hoặc `JPEG L` (truyền cực nhanh, vẫn đủ nét đăng Facebook/Instagram/Zalo).

### B. Kết nối 1 chạm với iPhone (2 cách)
1. **Cách 1 — Cáp USB-C (ổn định nhất, không bao giờ rớt mạng):**
   - Cắm cáp USB-C ↔ USB-C từ Canon R6 II vào iPhone 15/16 series (hoặc iPad USB-C).
   - Mở app **Lấy Ảnh Nhanh** → bấm **Kết nối 1 chạm (USB-C)** → duyệt ngay ảnh JPEG mới nhất trong thẻ nhớ!
2. **Cách 2 — Wi-Fi FTP (không dây):**
   - Bật **Personal Hotspot** trên iPhone (hoặc Wi-Fi chung).
   - Trên R6 II: **Menu → Wi-Fi/Bluetooth → Transfer images to FTP server**:
     - Mode: `Passive`
     - Port: `2121`
     - User/Pass: khớp với cấu hình trong mục *Cài đặt* của app.
     - **Auto transfer:** bật `Enable` (hoặc chọn thủ công đúng vài tấm khách xin để gửi ngay!).

---

## 2. Quy trình thực tế tại sự kiện (Pimax Studio)

1. Khách hỏi xin ảnh → mở app **Lấy Ảnh Nhanh** trên iPhone.
2. Bấm **Kết nối 1 chạm** → chọn **1 đến vài chục ảnh cá nhân** của khách (hoặc lọc nhanh *5–15 phút gần nhất*).
3. Bấm **Tạo mã QR** → đưa khách quét **đúng 1 mã QR**.
   - Khi có 4G/5G: app đẩy nhanh đúng nhóm ảnh đó lên Cloud, khách tải bằng **4G/5G hoặc Wi-Fi bất kỳ** của khách.
   - Khi mất sóng 4G: app tự bật chế độ **Offline Hotspot** dự phòng.
4. Khách tự vào trang **kính mờ chuẩn iOS của Pimax Studio** → chọn ảnh thích → áp LUT phóng sự cưới / chân dung, làm mịn da, crop → bấm **Lưu về điện thoại**.

---

## 3. Cài app lên iPhone từ máy Windows (không cần mua máy Mac)

1. Đẩy mã nguồn dự án này lên repository **GitHub**.
2. Vào tab **Actions** → chạy workflow **`Build iOS IPA (Pimax Studio - Lấy Ảnh Nhanh)`**.
3. Sau ~3 phút, tải file **`LayAnhNhanh-unsigned.ipa`** về máy Windows.
4. Tải **Sideloadly** (miễn phí trên Windows) → cắm cáp iPhone vào máy tính → kéo file `.ipa` vào → nhập Apple ID → bấm **Start**.
5. Trên iPhone: vào **Cài đặt → Cài đặt chung → VPN & Quản lý thiết bị → Tin cậy** là dùng được ngay!
   *(Tài khoản Apple ID miễn phí cần gia hạn lại 7 ngày/lần qua Sideloadly; tài khoản Apple Developer sẽ không cần gia hạn hàng tuần.)*
