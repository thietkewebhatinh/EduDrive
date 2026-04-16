# EduDrive – Hệ thống học video bảo mật

## Tổng quan dự án

**EduDrive** là nền tảng học video trực tuyến bảo mật, xây dựng trên Cloudflare Pages + Hono (TypeScript).

- Phát video từ Google Drive và/hoặc YouTube mà **ẩn hoàn toàn nguồn video** khỏi người dùng  
- Không có nút tải xuống, không lộ Drive ID, không lộ YouTube ID  
- Token JWT ngắn hạn (4h) bảo vệ mọi truy cập  

---

## URLs

- **Production**: https://hoc-ai.pages.dev  
- **Cloudflare Project**: `hoc-ai`

---

## Tính năng đã hoàn thiện

| Tính năng | Mô tả |
|-----------|-------|
| ✅ Stream proxy Drive | Phát video Google Drive trực tiếp qua worker, hỗ trợ Range requests (>4GB) |
| ✅ Custom video player | Ẩn native controls, PiP, download button; custom controls bar |
| ✅ Autoplay muted | Vượt autoplay policy của browser; unmute sau khi phát |
| ✅ Click-to-play fallback | Hiện nút ▶ khi autoplay bị chặn |
| ✅ YouTube backup | Phát từ YouTube khi Drive lỗi; ẩn YT Video ID hoàn toàn |
| ✅ YouTube-only video | Video chỉ cần YouTube link (không cần Drive) |
| ✅ Drive-only video | Video chỉ cần Drive ID (không cần YouTube) |
| ✅ Cả hai nguồn | Drive ưu tiên, YouTube tự động backup khi Drive lỗi |
| ✅ 3-tier fallback | Drive stream → Drive preview iframe → YouTube iframe |
| ✅ Admin panel | Quản lý khoá học / chương / video / người dùng |
| ✅ JWT auth | Đăng nhập, phân quyền admin/viewer |
| ✅ Cloudflare D1 | SQLite database, migrations, seed data |
| ✅ Import hàng loạt | Import JSON danh sách video |

---

## Quy tắc phát video

| Cấu hình video | Hành vi |
|----------------|---------|
| Chỉ Drive ID | Stream Drive → Drive preview iframe → hiện lỗi |
| Chỉ YouTube link | Phát YouTube ngay (bỏ qua phase Drive) |
| Cả hai | Drive ưu tiên → tự động fallback YouTube khi Drive lỗi |

> **Bắt buộc**: Video phải có ít nhất 1 nguồn (Drive hoặc YouTube).

---

## Kiến trúc dữ liệu

### Bảng `videos`
```sql
id           INTEGER PRIMARY KEY
chapter_id   INTEGER (FK → chapters)
title        TEXT NOT NULL
drive_file_id TEXT DEFAULT NULL  -- nullable: video chỉ YouTube không cần Drive
youtube_id   TEXT DEFAULT NULL   -- nullable: video chỉ Drive không cần YouTube
duration     TEXT
sort_order   INTEGER DEFAULT 0
is_active    INTEGER DEFAULT 1
```

### Luồng bảo mật
```
Client → /api/video/:id/token → JWT(fileId, youtubeId, exp=4h)
Client → /api/video/embed/:token → HTML player (ẩn IDs)
  ├─ Phase 1: <video> /api/video/stream/:token (Drive proxy)
  ├─ Phase 2: <iframe> /api/video/stream/:token?mode=p1/p2/p3 (Drive preview)
  └─ Phase 3: <iframe> /api/video/yt/:token → server inject YT embed
```

---

## Cấu trúc thư mục

```
webapp/
├── src/index.tsx          # Backend API + embed player (Hono + TypeScript)
├── public/static/
│   ├── app.js             # Frontend SPA (viewer + admin)
│   └── style.css          # CSS styles
├── migrations/
│   ├── 0001_init.sql       # Schema gốc
│   ├── 0002_fix_passwords.sql
│   ├── 0003_add_youtube_id.sql
│   └── 0004_nullable_drive_file_id.sql  # drive_file_id nullable
├── seed.sql               # Dữ liệu mẫu
├── wrangler.jsonc         # Cloudflare config
├── package.json
├── tsconfig.json
├── vite.config.ts
└── ecosystem.config.cjs   # PM2 config (dev sandbox)
```

---

## Hướng dẫn sử dụng

### Đăng nhập
- Truy cập `/login`
- Tài khoản mặc định: `admin` / `admin123`

### Thêm video (Admin)
1. Vào Admin Panel → Khoá học → Chương → Thêm video
2. Điền tên bài học
3. **Google Drive** (tùy chọn): paste link Drive hoặc File ID
4. **YouTube** (tùy chọn): paste link YouTube hoặc Video ID 11 ký tự
5. Phải có ít nhất 1 trong 2 nguồn

### Import hàng loạt
```json
[
  {"title": "Bài 1", "drive_file_id": "DRIVE_ID", "youtube_id": "YT_ID_backup", "duration": "10:30"},
  {"title": "Bài 2 (YouTube only)", "drive_file_id": "", "youtube_id": "https://youtu.be/VIDEO_ID"},
  {"title": "Bài 3 (Drive only)", "drive_file_id": "DRIVE_ID", "youtube_id": ""}
]
```

---

## Triển khai local

```bash
# 1. Giải nén và cài dependencies
tar -xzf hoc-ai-source-*.tar.gz
cd webapp && npm install

# 2. Tạo file env local
cat > .dev.vars <<'EOF'
JWT_SECRET=edudrive-default-secret-2024
EOF

# 3. Apply migrations local
npx wrangler d1 migrations apply hoc-ai --local

# 4. Seed data
npx wrangler d1 execute hoc-ai --local --file=./seed.sql

# 5. Build + run
npm run build
npx wrangler pages dev dist --d1=hoc-ai --local --port 3000
```

---

## Deploy lên Cloudflare Pages

```bash
# 1. Build
npm run build

# 2. Deploy pages
npx wrangler pages deploy dist --project-name hoc-ai

# 3. Apply migration production
npx wrangler d1 migrations apply hoc-ai --remote

# 4. Set JWT secret
npx wrangler pages secret put JWT_SECRET --project-name hoc-ai
```

---

## Tech Stack

| Layer | Công nghệ |
|-------|-----------|
| Runtime | Cloudflare Workers (Edge) |
| Backend | Hono v4 + TypeScript |
| Database | Cloudflare D1 (SQLite) |
| Frontend | Vanilla JS + Tailwind CSS (CDN) |
| Auth | JWT (HMAC-SHA256, custom implementation) |
| Build | Vite + @hono/vite-cloudflare-pages |
| Dev | Wrangler + PM2 |

---

## Lần cập nhật gần nhất

**2026-04-16** – Fix YouTube playback + Drive optional:
- YouTube-only video phát được (không cần Drive)
- Drive-only video không bị ảnh hưởng
- Iframe sandbox attributes sửa để YouTube embed hoạt động
- Admin form: cả 2 field đều optional, validation phía client + server
- Migration 0004: `drive_file_id` nullable
