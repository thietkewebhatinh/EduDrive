-- Sample course data for testing
INSERT OR IGNORE INTO courses (title, description, sort_order) VALUES 
  ('JavaScript Cơ Bản', 'Khóa học JavaScript từ đầu cho người mới bắt đầu', 1),
  ('Python Nâng Cao', 'Khóa học Python chuyên sâu với các dự án thực tế', 2),
  ('React & Next.js', 'Xây dựng ứng dụng web hiện đại với React và Next.js', 3);

-- Sample chapters
INSERT OR IGNORE INTO chapters (course_id, title, sort_order) VALUES
  (1, 'Chương 1: Giới thiệu JavaScript', 1),
  (1, 'Chương 2: Biến và Kiểu dữ liệu', 2),
  (1, 'Chương 3: Hàm và Scope', 3),
  (2, 'Chương 1: Python Basics Review', 1),
  (2, 'Chương 2: OOP trong Python', 2),
  (3, 'Chương 1: React Hooks', 1),
  (3, 'Chương 2: State Management', 2);

-- Sample videos (dùng Google Drive file ID thật của bạn)
INSERT OR IGNORE INTO videos (chapter_id, title, drive_file_id, duration, sort_order) VALUES
  (1, 'Bài 1: JavaScript là gì?', '1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs', '15:30', 1),
  (1, 'Bài 2: Cài đặt môi trường', '1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs', '20:15', 2),
  (2, 'Bài 1: Var, Let, Const', '1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs', '18:45', 1),
  (2, 'Bài 2: String và Number', '1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs', '22:00', 2),
  (3, 'Bài 1: Function Declaration', '1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs', '25:10', 1);

-- Sample viewer user (password: viewer123 - SHA256 hashed)
INSERT OR IGNORE INTO users (username, password_hash, role) VALUES
  ('viewer', '65375049b9e4d7cad6c9ba286fdeb9394b28135a3e84136404cfccfdcc438894', 'viewer');
