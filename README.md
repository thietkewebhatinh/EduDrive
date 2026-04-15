# EduDrive — Nền tảng Quản lý Video Học Tập

## Tổng quan
EduDrive là web app quản lý và xem video học tập từ Google Drive, hỗ trợ multi-account Drive storage.

**Tính năng chính:**
- 🔐 Đăng nhập bảo mật (JWT + cookie)
- 📚 Quản lý khóa học → chương → bài học
- ▶️ Xem video Google Drive trực tiếp (không cần tải xuống)
- 🔒 Ẩn link Drive hoàn toàn (Drive ID không bao giờ lộ ra frontend)
- ✅ Đánh dấu bài học đã xem / tiến độ học tập
- 👑 Admin panel: quản lý nội dung, người dùng, import hàng loạt
- 📱 Responsive design (mobile-friendly)

## URLs
- **Production**: https://edudrive-8ii.pages.dev
- **Local Dev**: http://localhost:3000

## Tài khoản mặc định
| Tên đăng nhập | Mật khẩu | Vai trò |
|---|---|---|
| admin | admin123 | 👑 Quản trị viên |
| viewer | viewer123 | 👤 Học viên |

> ⚠️ Hãy đổi mật khẩu admin ngay sau khi đăng nhập lần đầu!

## API Endpoints
| Method | Path | Mô tả |
|---|---|---|
| POST | `/api/auth/login` | Đăng nhập |
| GET | `/api/auth/me` | Thông tin user hiện tại |
| GET | `/api/courses` | Danh sách khóa học |
| GET | `/api/courses/:id/chapters` | Danh sách chương |
| GET | `/api/chapters/:id/videos` | Danh sách bài học |
| GET | `/api/video/:id/token` | Lấy token bảo mật để xem video |
| GET | `/api/video/embed/:token` | Embed video player (ẩn Drive ID) |
| POST | `/api/videos/:id/watched` | Đánh dấu đã xem |

## Cấu trúc Data
```
Course (Khóa học)
  └── Chapter (Chương)
        └── Video (Bài học)
              └── drive_file_id (ẩn, chỉ backend biết)
```

## Storage
- **Database**: Cloudflare D1 (SQLite) — ID: `1645cd69-80fe-4883-9bd9-3999223af61e`
- **Auth**: JWT tokens + HTTP-only cookies
- **Video**: Google Drive embed (token-based proxy)

## Bảo mật
- Drive File ID **không bao giờ** được gửi xuống frontend
- Video được phát qua backend proxy với token có thời hạn 2 giờ
- Không có nút/link nào dẫn thẳng đến Google Drive
- Context menu bị chặn trên trang xem video

## Fix video >100MB
Video lớn >100MB trên Google Drive thường bị chặn play. EduDrive giải quyết bằng:
1. Dùng URL strategy: `/preview?rm=minimal` (tắt toolbar Drive)
2. Fallback sang `/preview` tiêu chuẩn
3. Fallback sang `?usp=sharing&rm=minimal`
4. Fallback sang `docs.google.com` domain
5. Timeout 12s mỗi lần thử, tự động chuyển strategy

## Tech Stack
- **Backend**: Hono + TypeScript trên Cloudflare Workers
- **Database**: Cloudflare D1 (SQLite)
- **Frontend**: Vanilla JS SPA
- **CSS**: Custom dark theme (không dùng Tailwind)
- **Icons**: FontAwesome 6.5
- **HTTP**: Axios
- **Deploy**: Cloudflare Pages

## Deploy lên Cloudflare Pages

### Yêu cầu
1. Cloudflare API token với quyền: Pages Edit, D1 Edit, Workers Scripts Edit
2. D1 database đã tạo (ID: `1645cd69-80fe-4883-9bd9-3999223af61e`)

### Lệnh deploy
```bash
export CLOUDFLARE_API_TOKEN="your-token-here"
npm run build
npx wrangler pages deploy dist --project-name edudrive --commit-dirty=true
```

### Variables & Secrets
```bash
# JWT Secret (quan trọng!)
npx wrangler pages secret put JWT_SECRET --project-name edudrive
```

## Phát triển Local
```bash
# Cài dependencies
npm install

# Apply migrations (lần đầu)
npx wrangler d1 migrations apply edudrive-production --local

# Start local dev server
npm run build
pm2 start ecosystem.config.cjs

# Xem logs
pm2 logs edudrive --nostream
```

## Cập nhật gần đây (v2.0)
- ✨ Redesign UI với dark theme mới (blue-indigo palette)
- 🎨 Stat cards, welcome hero, improved video cards
- 🔧 Enhanced video embed với 4 fallback strategies cho video >100MB
- 🔒 Xóa hoàn toàn link Drive khỏi frontend
- 📱 Cải thiện responsive mobile
- 🛡️ Axios interceptor auto-logout khi hết phiên

---
*Last updated: April 2026*
