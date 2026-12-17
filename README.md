# Durian House – Quản lý nhân viên, chấm công & xếp lịch

Next.js 15 (App Router) + MongoDB. Ảnh chấm công lưu Google Drive (tuỳ chọn), thông báo qua Telegram (tuỳ chọn), AI Gemini (tuỳ chọn).

## Chức năng

| Nhóm | Chức năng |
|---|---|
| Nhân viên | Tự đăng ký tài khoản (tên đăng nhập + mật khẩu) hoặc được admin tạo sẵn; chờ duyệt |
| | Chấm công: kiểm tra thiết bị → GPS / WiFi quán → chụp khuôn mặt → giờ server; cảnh báo đi muộn / về sớm theo ca |
| | Lịch ca của tôi, đăng ký ca theo tuần, nhờ làm hộ / đổi ca, lịch sử công, gửi yêu cầu điều chỉnh, bảng lương sau khi công bố |
| | Trợ lý nội quy (AI), bảng tin nhắc việc theo ca, đổi màu giao diện |
| Admin | Đăng nhập `/admin/login`: **Admin Tổng** (tên `admin`, mật khẩu `OWNER_PASSWORD`) và các admin do Admin Tổng tạo ở **Quản lý admin**. Mọi admin dùng được mọi chức năng quản lý; riêng Quản lý admin và Cài đặt chung chỉ Admin Tổng |
| | Duyệt đăng ký, nhân viên (lương giờ có hiệu lực, thử việc), thiết bị |
| | Cơ sở, ca mẫu, xếp ca (duyệt đăng ký, xếp tự động, copy tuần), lịch làm việc |
| | Bảng chấm công, chấm hộ, sửa / xoá có lịch sử, tính lại giờ công |
| | Thưởng / phạt, bảng lương (phụ cấp, tạm ứng), công bố, khoá tháng; xuất Excel |
| | Nhắc nhở theo ca, thông báo, nhật ký hoạt động, dọn dữ liệu cũ |

## Cài đặt

1. Node.js **22** (`.nvmrc`), MongoDB (Atlas hoặc 6+).
2. `npm install`
3. `cp .env.example .env.local` rồi điền 6 biến bắt buộc: `MONGODB_URI`, `NEXTAUTH_URL`, `NEXTAUTH_SECRET`, `OWNER_PASSWORD`, `ENCRYPTION_KEY`, `CRON_SECRET`.
   - `ENCRYPTION_KEY` (64 ký tự hex) mã hoá STK ngân hàng và token Drive – **không đổi** sau khi đã có dữ liệu.
4. `npm run seed` (tuỳ chọn – app tự tạo Settings + cơ sở "Durian House" ở lần chạy đầu).
5. `npm run dev` → mở `http://localhost:3000/admin/login`, đăng nhập bằng tên `admin` / `OWNER_PASSWORD`, rồi đổi mật khẩu ở **Cài đặt → 🔑 Mật khẩu của bạn**.
6. Nhân viên mở `/register` để tạo tài khoản (tắt được ở Cài đặt) hoặc admin tạo ở trang Nhân viên.

### Tuỳ chọn

- **Google Drive** (lưu ảnh chấm công): tạo OAuth client Web, redirect URI `<NEXTAUTH_URL>/api/google/callback`, điền `GOOGLE_CLIENT_ID/SECRET`, rồi Admin Tổng bấm **Cài đặt → Kết nối Google Drive**. Chưa kết nối thì ảnh tạm giữ trong MongoDB.
- **Telegram**: `TELEGRAM_BOT_TOKEN`; chat ID nhóm chấm công nhập ở từng cơ sở (Admin → Cơ sở), nhóm nhận yêu cầu ở Cài đặt → Thông báo.
- **Gemini**: `GEMINI_API_KEY` (nhiều key cách dấu phẩy), cấu hình ở **Cài đặt → ✨ Cài đặt AI**. Kiểm tra key: `npm run check-gemini`.

## Triển khai (Vercel)

Import repo, nhập biến môi trường như trên (`.env.example`). Cron trong `vercel.json` (bảo vệ bằng `CRON_SECRET`):

| Path | Việc |
|---|---|
| `/api/cron/publish-payroll` | Công bố bảng lương tháng trước (00:00 ngày 5) |
| `/api/cron/hourly` | Đánh dấu quên check-out, upload lại ảnh chờ, bảng lương nháp, TTL index, tự dọn dữ liệu |
| `/api/cron/auto-checkout` | Tự check-out cuối ngày |
| `/api/cron/hours-recalc` | Tính lại giờ công |

## Lệnh

```bash
npm run dev        # chạy local
npm run typecheck  # kiểm tra kiểu
npm test           # unit test
npm run build      # build production
```

## Giao diện

Màu mặc định "Sầu riêng" theo logo: vàng thịt sầu riêng (`--color-primary`) + xanh lá vỏ (`--color-secondary`, `--color-nav`), chữ xanh đậm. Token màu ở `src/app/globals.css`, danh sách theme ở `src/lib/themes.ts`. Logo: `public/logo.png`, icon PWA `public/icon-*.png`, `src/app/icon.png`.
"# cham-cong" 
