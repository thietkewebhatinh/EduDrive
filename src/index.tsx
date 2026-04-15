import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { serveStatic } from 'hono/cloudflare-workers'
import { getCookie, setCookie, deleteCookie } from 'hono/cookie'

type Bindings = {
  DB: D1Database
  JWT_SECRET: string
  ADMIN_PASSWORD: string
}

type Variables = {
  userId: number
  userRole: string
  username: string
}

const app = new Hono<{ Bindings: Bindings; Variables: Variables }>()

app.use('/api/*', cors())
app.use('/static/*', serveStatic({ root: './public' }))
app.use('/favicon.ico', serveStatic({ root: './public' }))

// ─── Auth Helpers ───────────────────────────────────────────────
async function hashPassword(password: string): Promise<string> {
  const encoder = new TextEncoder()
  const data = encoder.encode(password)
  const hash = await crypto.subtle.digest('SHA-256', data)
  return Array.from(new Uint8Array(hash))
    .map(b => b.toString(16).padStart(2, '0'))
    .join('')
}

async function createToken(payload: object, secret: string): Promise<string> {
  const header = btoa(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))
  const body = btoa(JSON.stringify({ ...payload, iat: Date.now() }))
  const sig = await hmacSign(`${header}.${body}`, secret)
  return `${header}.${body}.${sig}`
}

async function verifyToken(token: string, secret: string): Promise<any | null> {
  try {
    const parts = token.split('.')
    if (parts.length !== 3) return null
    const [header, body, sig] = parts
    const expected = await hmacSign(`${header}.${body}`, secret)
    if (sig !== expected) return null
    return JSON.parse(atob(body))
  } catch {
    return null
  }
}

async function hmacSign(data: string, secret: string): Promise<string> {
  const enc = new TextEncoder()
  const key = await crypto.subtle.importKey(
    'raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']
  )
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(data))
  return btoa(String.fromCharCode(...new Uint8Array(sig)))
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '')
}

// ─── Auth Middleware ────────────────────────────────────────────
const authMiddleware = async (c: any, next: any) => {
  const token = getCookie(c, 'session') || c.req.header('Authorization')?.replace('Bearer ', '')
  if (!token) return c.json({ error: 'Unauthorized' }, 401)
  const secret = c.env?.JWT_SECRET || 'gdrive-video-manager-secret-2024'
  const payload = await verifyToken(token, secret)
  if (!payload) return c.json({ error: 'Invalid token' }, 401)
  c.set('userId', payload.userId)
  c.set('userRole', payload.role)
  c.set('username', payload.username)
  await next()
}

const adminMiddleware = async (c: any, next: any) => {
  if (c.get('userRole') !== 'admin') return c.json({ error: 'Forbidden' }, 403)
  await next()
}

// ─── API: Auth ──────────────────────────────────────────────────
app.post('/api/auth/login', async (c) => {
  const { username, password } = await c.req.json()
  if (!username || !password) return c.json({ error: 'Missing credentials' }, 400)

  const db = c.env?.DB
  const secret = c.env?.JWT_SECRET || 'gdrive-video-manager-secret-2024'

  let user: any
  if (db) {
    const hash = await hashPassword(password)
    user = await db.prepare('SELECT * FROM users WHERE username = ? AND password_hash = ? AND 1=1')
      .bind(username, hash).first()
  } else {
    // Fallback for local dev without D1
    if (username === 'admin' && password === 'admin123') {
      user = { id: 1, username: 'admin', role: 'admin' }
    } else if (username === 'viewer' && password === 'viewer123') {
      user = { id: 2, username: 'viewer', role: 'viewer' }
    }
  }

  if (!user) return c.json({ error: 'Invalid credentials' }, 401)

  const token = await createToken({ userId: user.id, username: user.username, role: user.role }, secret)
  setCookie(c, 'session', token, {
    httpOnly: true,
    secure: true,
    sameSite: 'Strict',
    maxAge: 60 * 60 * 24 * 7 // 7 days
  })
  return c.json({ success: true, user: { id: user.id, username: user.username, role: user.role }, token })
})

app.post('/api/auth/logout', (c) => {
  deleteCookie(c, 'session')
  return c.json({ success: true })
})

app.get('/api/auth/me', authMiddleware, (c) => {
  return c.json({ id: c.get('userId'), username: c.get('username'), role: c.get('userRole') })
})

// ─── API: Courses ───────────────────────────────────────────────
app.get('/api/courses', authMiddleware, async (c) => {
  const db = c.env?.DB
  if (!db) return c.json(getMockCourses())
  const courses = await db.prepare(`
    SELECT c.*, 
      (SELECT COUNT(*) FROM chapters ch WHERE ch.course_id = c.id) as chapter_count,
      (SELECT COUNT(*) FROM videos v JOIN chapters ch ON v.chapter_id = ch.id WHERE ch.course_id = c.id) as video_count
    FROM courses c WHERE c.is_active = 1 ORDER BY c.sort_order, c.created_at
  `).all()
  return c.json(courses.results)
})

app.post('/api/courses', authMiddleware, adminMiddleware, async (c) => {
  const { title, description, thumbnail_url, drive_folder_id, sort_order } = await c.req.json()
  if (!title) return c.json({ error: 'Title required' }, 400)
  const db = c.env?.DB
  if (!db) return c.json({ error: 'DB not configured' }, 500)
  const result = await db.prepare(
    'INSERT INTO courses (title, description, thumbnail_url, drive_folder_id, sort_order) VALUES (?, ?, ?, ?, ?)'
  ).bind(title, description || null, thumbnail_url || null, drive_folder_id || null, sort_order || 0).run()
  return c.json({ id: result.meta.last_row_id, title, description })
})

app.put('/api/courses/:id', authMiddleware, adminMiddleware, async (c) => {
  const id = c.req.param('id')
  const { title, description, thumbnail_url, drive_folder_id, sort_order, is_active } = await c.req.json()
  const db = c.env?.DB
  if (!db) return c.json({ error: 'DB not configured' }, 500)
  await db.prepare(
    'UPDATE courses SET title=?, description=?, thumbnail_url=?, drive_folder_id=?, sort_order=?, is_active=?, updated_at=CURRENT_TIMESTAMP WHERE id=?'
  ).bind(title, description, thumbnail_url, drive_folder_id, sort_order, is_active ?? 1, id).run()
  return c.json({ success: true })
})

app.delete('/api/courses/:id', authMiddleware, adminMiddleware, async (c) => {
  const id = c.req.param('id')
  const db = c.env?.DB
  if (!db) return c.json({ error: 'DB not configured' }, 500)
  await db.prepare('DELETE FROM courses WHERE id=?').bind(id).run()
  return c.json({ success: true })
})

// ─── API: Chapters ──────────────────────────────────────────────
app.get('/api/courses/:courseId/chapters', authMiddleware, async (c) => {
  const courseId = c.req.param('courseId')
  const db = c.env?.DB
  if (!db) return c.json(getMockChapters())
  const chapters = await db.prepare(`
    SELECT ch.*,
      (SELECT COUNT(*) FROM videos v WHERE v.chapter_id = ch.id) as video_count
    FROM chapters ch WHERE ch.course_id = ? ORDER BY ch.sort_order, ch.created_at
  `).bind(courseId).all()
  return c.json(chapters.results)
})

app.post('/api/courses/:courseId/chapters', authMiddleware, adminMiddleware, async (c) => {
  const courseId = c.req.param('courseId')
  const { title, description, sort_order } = await c.req.json()
  if (!title) return c.json({ error: 'Title required' }, 400)
  const db = c.env?.DB
  if (!db) return c.json({ error: 'DB not configured' }, 500)
  const result = await db.prepare(
    'INSERT INTO chapters (course_id, title, description, sort_order) VALUES (?, ?, ?, ?)'
  ).bind(courseId, title, description || null, sort_order || 0).run()
  return c.json({ id: result.meta.last_row_id, title })
})

app.put('/api/chapters/:id', authMiddleware, adminMiddleware, async (c) => {
  const id = c.req.param('id')
  const { title, description, sort_order } = await c.req.json()
  const db = c.env?.DB
  if (!db) return c.json({ error: 'DB not configured' }, 500)
  await db.prepare('UPDATE chapters SET title=?, description=?, sort_order=? WHERE id=?')
    .bind(title, description, sort_order, id).run()
  return c.json({ success: true })
})

app.delete('/api/chapters/:id', authMiddleware, adminMiddleware, async (c) => {
  const id = c.req.param('id')
  const db = c.env?.DB
  if (!db) return c.json({ error: 'DB not configured' }, 500)
  await db.prepare('DELETE FROM chapters WHERE id=?').bind(id).run()
  return c.json({ success: true })
})

// ─── API: Videos ────────────────────────────────────────────────
app.get('/api/chapters/:chapterId/videos', authMiddleware, async (c) => {
  const chapterId = c.req.param('chapterId')
  const userId = c.get('userId')
  const db = c.env?.DB
  if (!db) return c.json(getMockVideos())
  const videos = await db.prepare(`
    SELECT v.*,
      CASE WHEN wp.id IS NOT NULL THEN 1 ELSE 0 END as watched
    FROM videos v
    LEFT JOIN watch_progress wp ON wp.video_id = v.id AND wp.user_id = ?
    WHERE v.chapter_id = ? AND v.is_active = 1
    ORDER BY v.sort_order, v.created_at
  `).bind(userId, chapterId).all()
  return c.json(videos.results)
})

app.post('/api/chapters/:chapterId/videos', authMiddleware, adminMiddleware, async (c) => {
  const chapterId = c.req.param('chapterId')
  const { title, description, drive_file_id, duration, sort_order } = await c.req.json()
  if (!title || !drive_file_id) return c.json({ error: 'Title and drive_file_id required' }, 400)
  const db = c.env?.DB
  if (!db) return c.json({ error: 'DB not configured' }, 500)
  const result = await db.prepare(
    'INSERT INTO videos (chapter_id, title, description, drive_file_id, duration, sort_order) VALUES (?, ?, ?, ?, ?, ?)'
  ).bind(chapterId, title, description || null, drive_file_id, duration || null, sort_order || 0).run()
  return c.json({ id: result.meta.last_row_id, title })
})

app.put('/api/videos/:id', authMiddleware, adminMiddleware, async (c) => {
  const id = c.req.param('id')
  const { title, description, drive_file_id, duration, sort_order, is_active } = await c.req.json()
  const db = c.env?.DB
  if (!db) return c.json({ error: 'DB not configured' }, 500)
  await db.prepare(
    'UPDATE videos SET title=?, description=?, drive_file_id=?, duration=?, sort_order=?, is_active=?, updated_at=CURRENT_TIMESTAMP WHERE id=?'
  ).bind(title, description, drive_file_id, duration, sort_order, is_active ?? 1, id).run()
  return c.json({ success: true })
})

app.delete('/api/videos/:id', authMiddleware, adminMiddleware, async (c) => {
  const id = c.req.param('id')
  const db = c.env?.DB
  if (!db) return c.json({ error: 'DB not configured' }, 500)
  await db.prepare('DELETE FROM videos WHERE id=?').bind(id).run()
  return c.json({ success: true })
})

// Mark video as watched
app.post('/api/videos/:id/watched', authMiddleware, async (c) => {
  const id = c.req.param('id')
  const userId = c.get('userId')
  const db = c.env?.DB
  if (!db) return c.json({ success: true })
  await db.prepare('INSERT OR REPLACE INTO watch_progress (user_id, video_id) VALUES (?, ?)')
    .bind(userId, id).run()
  return c.json({ success: true })
})

// ─── API: Users (admin only) ─────────────────────────────────────
app.get('/api/users', authMiddleware, adminMiddleware, async (c) => {
  const db = c.env?.DB
  if (!db) return c.json([])
  const users = await db.prepare('SELECT id, username, role, created_at FROM users ORDER BY created_at').all()
  return c.json(users.results)
})

app.post('/api/users', authMiddleware, adminMiddleware, async (c) => {
  const { username, password, role } = await c.req.json()
  if (!username || !password) return c.json({ error: 'Username and password required' }, 400)
  const db = c.env?.DB
  if (!db) return c.json({ error: 'DB not configured' }, 500)
  const hash = await hashPassword(password)
  try {
    const result = await db.prepare('INSERT INTO users (username, password_hash, role) VALUES (?, ?, ?)')
      .bind(username, hash, role || 'viewer').run()
    return c.json({ id: result.meta.last_row_id, username, role: role || 'viewer' })
  } catch {
    return c.json({ error: 'Username already exists' }, 409)
  }
})

app.delete('/api/users/:id', authMiddleware, adminMiddleware, async (c) => {
  const id = c.req.param('id')
  if (Number(id) === 1) return c.json({ error: 'Cannot delete root admin' }, 403)
  const db = c.env?.DB
  if (!db) return c.json({ error: 'DB not configured' }, 500)
  await db.prepare('DELETE FROM users WHERE id=?').bind(id).run()
  return c.json({ success: true })
})

app.put('/api/users/:id/password', authMiddleware, async (c) => {
  const id = c.req.param('id')
  const userId = c.get('userId')
  const userRole = c.get('userRole')
  if (userRole !== 'admin' && Number(id) !== userId) return c.json({ error: 'Forbidden' }, 403)
  const { password } = await c.req.json()
  if (!password || password.length < 6) return c.json({ error: 'Password must be at least 6 characters' }, 400)
  const db = c.env?.DB
  if (!db) return c.json({ error: 'DB not configured' }, 500)
  const hash = await hashPassword(password)
  await db.prepare('UPDATE users SET password_hash=? WHERE id=?').bind(hash, id).run()
  return c.json({ success: true })
})

// ─── Mock Data (for dev without D1) ─────────────────────────────
function getMockCourses() {
  return [
    { id: 1, title: 'JavaScript Cơ Bản', description: 'Học JS từ đầu', chapter_count: 3, video_count: 8, sort_order: 1 },
    { id: 2, title: 'Python Nâng Cao', description: 'Python chuyên sâu', chapter_count: 2, video_count: 6, sort_order: 2 },
    { id: 3, title: 'React & Next.js', description: 'Frontend hiện đại', chapter_count: 2, video_count: 5, sort_order: 3 },
  ]
}
function getMockChapters() {
  return [
    { id: 1, title: 'Chương 1: Giới thiệu', video_count: 3, sort_order: 1 },
    { id: 2, title: 'Chương 2: Biến và Kiểu dữ liệu', video_count: 4, sort_order: 2 },
  ]
}
function getMockVideos() {
  return [
    { id: 1, title: 'Bài 1: Demo Video', drive_file_id: '1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs', duration: '15:30', watched: 0, sort_order: 1 },
    { id: 2, title: 'Bài 2: Cài đặt môi trường', drive_file_id: '1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs', duration: '20:15', watched: 1, sort_order: 2 },
  ]
}

// ─── Frontend Routes ─────────────────────────────────────────────
const getHtmlPage = () => `<!DOCTYPE html>
<html lang="vi">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>EduDrive - Quản lý Video Học Tập</title>
<script src="https://cdn.tailwindcss.com"></script>
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/@fortawesome/fontawesome-free@6.4.0/css/all.min.css">
<script src="https://cdn.jsdelivr.net/npm/axios@1.6.0/dist/axios.min.js"></script>
<style>
  * { box-sizing: border-box; }
  body { font-family: 'Segoe UI', system-ui, sans-serif; background: #0f172a; color: #e2e8f0; }
  ::-webkit-scrollbar { width: 6px; } 
  ::-webkit-scrollbar-track { background: #1e293b; } 
  ::-webkit-scrollbar-thumb { background: #475569; border-radius: 3px; }
  .sidebar { width: 280px; min-width: 280px; }
  .glass { background: rgba(255,255,255,0.05); backdrop-filter: blur(10px); border: 1px solid rgba(255,255,255,0.1); }
  .btn-primary { background: linear-gradient(135deg, #6366f1, #8b5cf6); }
  .btn-primary:hover { background: linear-gradient(135deg, #5558e8, #7c3aed); }
  .video-card:hover { transform: translateY(-2px); box-shadow: 0 8px 25px rgba(99,102,241,0.3); }
  .course-item:hover, .chapter-item:hover { background: rgba(99,102,241,0.1); }
  .course-item.active, .chapter-item.active { background: rgba(99,102,241,0.2); border-left: 3px solid #6366f1; }
  .fade-in { animation: fadeIn 0.3s ease; }
  @keyframes fadeIn { from { opacity: 0; transform: translateY(10px); } to { opacity: 1; transform: translateY(0); } }
  .modal-overlay { background: rgba(0,0,0,0.7); backdrop-filter: blur(4px); }
  iframe { border: none; }
  .progress-bar { background: linear-gradient(90deg, #6366f1, #8b5cf6); }
  .tag { background: rgba(99,102,241,0.2); color: #a5b4fc; border: 1px solid rgba(99,102,241,0.3); }
  @media (max-width: 768px) {
    .sidebar { width: 100%; min-width: unset; position: fixed; z-index: 40; transform: translateX(-100%); transition: transform 0.3s; }
    .sidebar.open { transform: translateX(0); }
    .main-content { margin-left: 0 !important; }
  }
</style>
</head>
<body>
<div id="app"></div>
<script src="/static/app.js"></script>
</body>
</html>`

app.get('/', (c) => c.html(getHtmlPage()))
app.get('/watch/*', (c) => c.html(getHtmlPage()))
app.get('/admin/*', (c) => c.html(getHtmlPage()))
app.get('/login', (c) => c.html(getHtmlPage()))

export default app
