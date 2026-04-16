-- Migration 0004: Cho phép drive_file_id NULL (video chỉ có YouTube không cần Drive)
-- Vì SQLite không hỗ trợ ALTER COLUMN trực tiếp, ta dùng cách tạo bảng mới

-- Bước 1: Tạo bảng videos mới với drive_file_id nullable
CREATE TABLE IF NOT EXISTS videos_new (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  chapter_id INTEGER NOT NULL,
  title TEXT NOT NULL,
  description TEXT,
  drive_file_id TEXT DEFAULT NULL,  -- NULL nếu video chỉ dùng YouTube
  youtube_id TEXT DEFAULT NULL,     -- NULL nếu video chỉ dùng Drive
  duration TEXT,
  sort_order INTEGER DEFAULT 0,
  is_active INTEGER DEFAULT 1,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (chapter_id) REFERENCES chapters(id) ON DELETE CASCADE
);

-- Bước 2: Copy dữ liệu cũ sang bảng mới
INSERT INTO videos_new (id, chapter_id, title, description, drive_file_id, youtube_id, duration, sort_order, is_active, created_at, updated_at)
SELECT id, chapter_id, title, description, drive_file_id, youtube_id, duration, sort_order, is_active, created_at, updated_at
FROM videos;

-- Bước 3: Xóa bảng cũ và đổi tên bảng mới
DROP TABLE videos;
ALTER TABLE videos_new RENAME TO videos;

-- Bước 4: Tạo lại indexes
CREATE INDEX IF NOT EXISTS idx_videos_chapter_id ON videos(chapter_id);
CREATE INDEX IF NOT EXISTS idx_videos_youtube_id ON videos(youtube_id) WHERE youtube_id IS NOT NULL;
