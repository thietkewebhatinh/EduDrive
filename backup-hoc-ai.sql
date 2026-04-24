PRAGMA defer_foreign_keys=TRUE;
CREATE TABLE d1_migrations(
		id         INTEGER PRIMARY KEY AUTOINCREMENT,
		name       TEXT UNIQUE,
		applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL
);
INSERT INTO "d1_migrations" ("id","name","applied_at") VALUES(1,'0001_init.sql','2026-04-15 14:34:18');
INSERT INTO "d1_migrations" ("id","name","applied_at") VALUES(2,'0002_fix_passwords.sql','2026-04-15 15:07:47');
INSERT INTO "d1_migrations" ("id","name","applied_at") VALUES(3,'0003_add_youtube_id.sql','2026-04-16 13:52:42');
INSERT INTO "d1_migrations" ("id","name","applied_at") VALUES(4,'0004_nullable_drive_file_id.sql','2026-04-16 15:06:36');
CREATE TABLE users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'viewer', 
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);
INSERT INTO "users" ("id","username","password_hash","role","created_at") VALUES(1,'admin','2a95bc6f728cdd9d2d07d34b60796b984d79c48e06535efe1fbc2d213294ca06','admin','2026-04-15 14:34:18');
INSERT INTO "users" ("id","username","password_hash","role","created_at") VALUES(2,'viewer','2a95bc6f728cdd9d2d07d34b60796b984d79c48e06535efe1fbc2d213294ca06','viewer','2026-04-15 14:34:35');
CREATE TABLE courses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  description TEXT,
  thumbnail_url TEXT,
  drive_folder_id TEXT, 
  sort_order INTEGER DEFAULT 0,
  is_active INTEGER DEFAULT 1,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);
INSERT INTO "courses" ("id","title","description","thumbnail_url","drive_folder_id","sort_order","is_active","created_at","updated_at") VALUES(1,'JavaScript Cơ Bản','Khóa học JavaScript từ đầu cho người mới bắt đầu',NULL,'',2,1,'2026-04-15 14:34:35','2026-04-17 08:58:54');
INSERT INTO "courses" ("id","title","description","thumbnail_url","drive_folder_id","sort_order","is_active","created_at","updated_at") VALUES(2,'Python Nâng Cao','Khóa học Python chuyên sâu với các dự án thực tế',NULL,NULL,2,1,'2026-04-15 14:34:35','2026-04-15 14:34:35');
INSERT INTO "courses" ("id","title","description","thumbnail_url","drive_folder_id","sort_order","is_active","created_at","updated_at") VALUES(3,'React & Next.js','Xây dựng ứng dụng web hiện đại với React và Next.js',NULL,NULL,3,1,'2026-04-15 14:34:35','2026-04-15 14:34:35');
INSERT INTO "courses" ("id","title","description","thumbnail_url","drive_folder_id","sort_order","is_active","created_at","updated_at") VALUES(4,'Test','','https://i.postimg.cc/13KkcbPL/11-BAI-HOC-THAY-DOI-TU-DUY-TU-JIM-ROHN.jpg','',1,1,'2026-04-16 08:37:47','2026-04-17 08:58:42');
INSERT INTO "courses" ("id","title","description","thumbnail_url","drive_folder_id","sort_order","is_active","created_at","updated_at") VALUES(7,'Khóa học AI','Đào tạo chuyên sâu về AI','https://askany.com/_next/image?url=https%3A%2F%2Fd2czqxs5dso3qv.cloudfront.net%2Fimages%2Fa934ee10-2a59-41b2-a35c-29a3eb4f5b0c.png&w=1920&q=75','',0,1,'2026-04-17 08:56:10','2026-04-17 08:58:32');
CREATE TABLE chapters (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  course_id INTEGER NOT NULL,
  title TEXT NOT NULL,
  description TEXT,
  sort_order INTEGER DEFAULT 0,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE
);
INSERT INTO "chapters" ("id","course_id","title","description","sort_order","created_at") VALUES(1,1,'Chương 1: Giới thiệu JavaScript',NULL,1,'2026-04-15 14:34:35');
INSERT INTO "chapters" ("id","course_id","title","description","sort_order","created_at") VALUES(2,1,'Chương 2: Biến và Kiểu dữ liệu',NULL,2,'2026-04-15 14:34:35');
INSERT INTO "chapters" ("id","course_id","title","description","sort_order","created_at") VALUES(3,1,'Chương 3: Hàm và Scope',NULL,3,'2026-04-15 14:34:35');
INSERT INTO "chapters" ("id","course_id","title","description","sort_order","created_at") VALUES(4,2,'Chương 1: Python Basics Review',NULL,1,'2026-04-15 14:34:35');
INSERT INTO "chapters" ("id","course_id","title","description","sort_order","created_at") VALUES(5,2,'Chương 2: OOP trong Python',NULL,2,'2026-04-15 14:34:35');
INSERT INTO "chapters" ("id","course_id","title","description","sort_order","created_at") VALUES(6,3,'Chương 1: React Hooks',NULL,1,'2026-04-15 14:34:35');
INSERT INTO "chapters" ("id","course_id","title","description","sort_order","created_at") VALUES(7,3,'Chương 2: State Management',NULL,2,'2026-04-15 14:34:35');
INSERT INTO "chapters" ("id","course_id","title","description","sort_order","created_at") VALUES(8,4,'Tesst',NULL,0,'2026-04-16 08:37:55');
CREATE TABLE watch_progress (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  video_id INTEGER NOT NULL,
  watched_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(user_id, video_id),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (video_id) REFERENCES videos(id) ON DELETE CASCADE
);
INSERT INTO "watch_progress" ("id","user_id","video_id","watched_at") VALUES(1,2,103,'2026-04-17 01:55:35');
CREATE TABLE IF NOT EXISTS "videos" (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  chapter_id INTEGER NOT NULL,
  title TEXT NOT NULL,
  description TEXT,
  drive_file_id TEXT DEFAULT NULL,  
  youtube_id TEXT DEFAULT NULL,     
  duration TEXT,
  sort_order INTEGER DEFAULT 0,
  is_active INTEGER DEFAULT 1,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (chapter_id) REFERENCES chapters(id) ON DELETE CASCADE
);
INSERT INTO "videos" ("id","chapter_id","title","description","drive_file_id","youtube_id","duration","sort_order","is_active","created_at","updated_at") VALUES(1,1,'Bài 1: JavaScript là gì?',NULL,'1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs',NULL,'15:30',1,1,'2026-04-15 14:34:35','2026-04-15 14:34:35');
INSERT INTO "videos" ("id","chapter_id","title","description","drive_file_id","youtube_id","duration","sort_order","is_active","created_at","updated_at") VALUES(2,1,'Bài 2: Cài đặt môi trường',NULL,'1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs',NULL,'20:15',2,1,'2026-04-15 14:34:35','2026-04-15 14:34:35');
INSERT INTO "videos" ("id","chapter_id","title","description","drive_file_id","youtube_id","duration","sort_order","is_active","created_at","updated_at") VALUES(3,2,'Bài 1: Var, Let, Const',NULL,'1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs',NULL,'18:45',1,1,'2026-04-15 14:34:35','2026-04-15 14:34:35');
INSERT INTO "videos" ("id","chapter_id","title","description","drive_file_id","youtube_id","duration","sort_order","is_active","created_at","updated_at") VALUES(4,2,'Bài 2: String và Number',NULL,'1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs',NULL,'22:00',2,1,'2026-04-15 14:34:35','2026-04-15 14:34:35');
INSERT INTO "videos" ("id","chapter_id","title","description","drive_file_id","youtube_id","duration","sort_order","is_active","created_at","updated_at") VALUES(5,3,'Bài 1: Function Declaration',NULL,'1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs',NULL,'25:10',1,1,'2026-04-15 14:34:35','2026-04-15 14:34:35');
INSERT INTO "videos" ("id","chapter_id","title","description","drive_file_id","youtube_id","duration","sort_order","is_active","created_at","updated_at") VALUES(6,1,'Bài 0 : Test  dưới 100MB',NULL,'1fHfaX27uchU8f23hqlSgQqQ5WbUzprRc',NULL,NULL,0,1,'2026-04-15 14:43:53','2026-04-15 14:43:53');
INSERT INTO "videos" ("id","chapter_id","title","description","drive_file_id","youtube_id","duration","sort_order","is_active","created_at","updated_at") VALUES(7,1,'Bài 00: Test > 100MB',NULL,'1hgRmn7MIgveyGGfvRubA2V4wZsfDFQ-z',NULL,NULL,0,1,'2026-04-15 14:45:05','2026-04-15 14:45:05');
INSERT INTO "videos" ("id","chapter_id","title","description","drive_file_id","youtube_id","duration","sort_order","is_active","created_at","updated_at") VALUES(100,1,'Test > 100MB (4GB)',NULL,'1hgRmn7MIgveyGGfvRubA2V4wZsfDFQ-z','dQw4w9WgXcQ','4GB',0,1,'2026-04-15 15:06:30','2026-04-15 15:06:30');
INSERT INTO "videos" ("id","chapter_id","title","description","drive_file_id","youtube_id","duration","sort_order","is_active","created_at","updated_at") VALUES(101,8,'Bài 1: Test video <100MB','','1fHfaX27uchU8f23hqlSgQqQ5WbUzprRc','Z6tM5LkFgIc',NULL,0,1,'2026-04-16 08:46:27','2026-04-16 14:08:23');
INSERT INTO "videos" ("id","chapter_id","title","description","drive_file_id","youtube_id","duration","sort_order","is_active","created_at","updated_at") VALUES(102,8,'Bài 2: Test Video > 100Mb 4Gb',NULL,'1hgRmn7MIgveyGGfvRubA2V4wZsfDFQ-z',NULL,NULL,0,1,'2026-04-16 08:47:07','2026-04-16 08:47:07');
INSERT INTO "videos" ("id","chapter_id","title","description","drive_file_id","youtube_id","duration","sort_order","is_active","created_at","updated_at") VALUES(103,8,'Bài 3: Test Youtobe','Hướng dẫn học AI',NULL,'Z6tM5LkFgIc',NULL,0,1,'2026-04-16 14:02:49','2026-04-16 15:09:20');
DELETE FROM sqlite_sequence;
INSERT INTO "sqlite_sequence" ("name","seq") VALUES('users',2);
INSERT INTO "sqlite_sequence" ("name","seq") VALUES('d1_migrations',4);
INSERT INTO "sqlite_sequence" ("name","seq") VALUES('courses',7);
INSERT INTO "sqlite_sequence" ("name","seq") VALUES('chapters',8);
INSERT INTO "sqlite_sequence" ("name","seq") VALUES('videos',104);
INSERT INTO "sqlite_sequence" ("name","seq") VALUES('watch_progress',1);
CREATE INDEX idx_chapters_course_id ON chapters(course_id);
CREATE INDEX idx_watch_progress_user ON watch_progress(user_id);
CREATE INDEX idx_videos_chapter_id ON videos(chapter_id);
CREATE INDEX idx_videos_youtube_id ON videos(youtube_id) WHERE youtube_id IS NOT NULL;
