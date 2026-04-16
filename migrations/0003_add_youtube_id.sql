-- Migration 0003: Thêm cột youtube_id làm nguồn backup cho video
-- youtube_id: Video ID trên YouTube (phần sau watch?v=), ví dụ: dQw4w9WgXcQ
-- Chỉ admin mới thấy giá trị này — client chỉ nhận embed token
ALTER TABLE videos ADD COLUMN youtube_id TEXT DEFAULT NULL;

-- Index để kiểm tra nhanh video nào có YouTube backup
CREATE INDEX IF NOT EXISTS idx_videos_youtube_id ON videos(youtube_id) WHERE youtube_id IS NOT NULL;
