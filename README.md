# EduDrive - Quản lý Video Học Tập từ Google Drive

## Tổng quan
Web app quản lý và xem video học tập lưu trữ trên Google Drive. Hỗ trợ đa tài khoản Gmail, tổ chức theo khóa học → chương → video.

## Tính năng đã hoàn thành
- ✅ **Đăng nhập bảo mật** với JWT token (admin & viewer)
- ✅ **Xem video** trực tiếp từ Google Drive (embed iframe, không cần download)
- ✅ **Quản lý khóa học** theo cấu trúc: Khóa học → Chương → Video  
- ✅ **Sidebar navigation** với danh sách khóa học/chương
- ✅ **Playlist** xem liên tiếp các video trong cùng chương
- ✅ **Đánh dấu đã xem** cho từng video
- ✅ **Trang admin** quản lý courses/chapters/videos/users
- ✅ **Import hàng loạt** video bằng JSON
- ✅ **Lấy Drive ID** tự động từ link Google Drive
- ✅ **Quản lý người dùng** (thêm/xóa/đổi mật khẩu)
- ✅ **Tìm kiếm** khóa học trong sidebar

## Tài khoản mặc định
| Username | Password | Vai trò |
|----------|----------|---------|
| admin | admin123 | Admin (toàn quyền) |
| viewer | viewer123 | Viewer (chỉ xem) |

> **⚠️ Quan trọng**: Đổi mật khẩu admin ngay sau khi deploy!

## Cấu trúc URL
| URL | Mô tả |
|-----|-------|
| `/` | Trang chủ - danh sách khóa học |
| `/login` | Trang đăng nhập |
| `/watch/:id` | Xem video |
| `/admin` | Trang quản trị (admin only) |
| `/api/auth/login` | POST - Đăng nhập |
| `/api/courses` | GET/POST - Danh sách/thêm khóa học |
| `/api/courses/:id/chapters` | GET/POST - Chapters của khóa học |
| `/api/chapters/:id/videos` | GET/POST - Videos của chương |
| `/api/videos/:id` | PUT/DELETE - Sửa/xóa video |
| `/api/users` | GET/POST - Quản lý users (admin) |

## Cấu trúc dữ liệu
```
courses → chapters → videos
                     ↓
               watch_progress (user × video)
```

## Hướng dẫn thêm video
1. Mở file video trên Google Drive → chuột phải → **Chia sẻ** → **Bất kỳ ai có liên kết**
2. Vào **Admin → Import** → Paste link để lấy File ID tự động
3. Hoặc vào **Admin → Khóa học** → chọn Chương → Thêm video

## Deploy với Cloudflare D1
```bash
# 1. Tạo D1 database
npx wrangler d1 create edudrive-production

# 2. Copy database_id vào wrangler.jsonc

# 3. Chạy migrations
npm run db:migrate:prod

# 4. Deploy
npm run deploy
```

## Tech Stack
- **Backend**: Hono (TypeScript) + Cloudflare Workers
- **Frontend**: Vanilla JS + TailwindCSS CDN + FontAwesome
- **Database**: Cloudflare D1 (SQLite) - production | In-memory mock - dev
- **Auth**: Custom JWT (HMAC-SHA256)
- **Video**: Google Drive embed iframe
- **Deploy**: Cloudflare Pages

## Deploy với Cloudflare D1 (đã hoàn thành)
| Thành phần | Chi tiết |
|-----------|---------|
| **Pages URL** | https://edudrive-8ii.pages.dev |
| **D1 Database** | `edudrive-production` |
| **Database ID** | `1645cd69-80fe-4883-9bd9-3999223af61e` |
| **Account ID** | `b457ad403673fb106d0a5320e44c5d3f` |
| **JWT Secret** | Stored as Cloudflare Pages secret |

## Platform
- **Platform**: Cloudflare Pages + D1 Database
- **Status**: ✅ Active (Production)
- **Production URL**: https://edudrive-8ii.pages.dev
- **Last Updated**: 2026-04-15
