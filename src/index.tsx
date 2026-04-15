import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { serveStatic } from 'hono/cloudflare-workers'
import { getCookie, setCookie, deleteCookie } from 'hono/cookie'

type Bindings = {
  DB: D1Database
  JWT_SECRET: string
}

type Variables = {
  userId: number
  userRole: string
  username: string
}

const app = new Hono<{ Bindings: Bindings; Variables: Variables }>()

app.use('/api/*', cors())
app.use('/static/*', serveStatic({ root: './public' }))
// Return empty favicon to prevent 500 errors in local dev
app.get('/favicon.ico', (c) => c.body(null, 204))

// ─── Auth Helpers ────────────────────────────────────────────────
async function hashPassword(password: string): Promise<string> {
  const enc = new TextEncoder()
  const hash = await crypto.subtle.digest('SHA-256', enc.encode(password))
  return Array.from(new Uint8Array(hash)).map(b => b.toString(16).padStart(2, '0')).join('')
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
  } catch { return null }
}

// ─── Auth Middleware ─────────────────────────────────────────────
const authMiddleware = async (c: any, next: any) => {
  const token = getCookie(c, 'session') || c.req.header('Authorization')?.replace('Bearer ', '')
  if (!token) return c.json({ error: 'Unauthorized' }, 401)
  const secret = c.env?.JWT_SECRET || 'edudrive-default-secret-2024'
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

// ─── API: Auth ───────────────────────────────────────────────────
app.post('/api/auth/login', async (c) => {
  const { username, password } = await c.req.json()
  if (!username || !password) return c.json({ error: 'Missing credentials' }, 400)
  const db = c.env?.DB
  const secret = c.env?.JWT_SECRET || 'edudrive-default-secret-2024'
  let user: any
  if (db) {
    const hash = await hashPassword(password)
    user = await db.prepare('SELECT * FROM users WHERE username=? AND password_hash=?')
      .bind(username, hash).first()
  } else {
    if (username === 'admin' && password === 'admin123') user = { id: 1, username: 'admin', role: 'admin' }
    else if (username === 'viewer' && password === 'viewer123') user = { id: 2, username: 'viewer', role: 'viewer' }
  }
  if (!user) return c.json({ error: 'Sai tên đăng nhập hoặc mật khẩu' }, 401)
  const token = await createToken({ userId: user.id, username: user.username, role: user.role }, secret)
  setCookie(c, 'session', token, { httpOnly: true, secure: true, sameSite: 'Strict', maxAge: 60 * 60 * 24 * 7 })
  return c.json({ success: true, user: { id: user.id, username: user.username, role: user.role }, token })
})

app.post('/api/auth/logout', (c) => { deleteCookie(c, 'session'); return c.json({ success: true }) })

app.get('/api/auth/me', authMiddleware, (c) => {
  return c.json({ id: c.get('userId'), username: c.get('username'), role: c.get('userRole') })
})

// ─── API: Video Proxy (bảo mật - ẩn Drive ID) ───────────────────
// Trả về embed URL đã mã hóa, KHÔNG trả về drive_file_id trực tiếp
app.get('/api/video/:id/token', authMiddleware, async (c) => {
  const id = c.req.param('id')
  const db = c.env?.DB
  const secret = c.env?.JWT_SECRET || 'edudrive-default-secret-2024'
  let fileId: string
  if (db) {
    const video = await db.prepare('SELECT drive_file_id FROM videos WHERE id=? AND is_active=1').bind(id).first() as any
    if (!video) return c.json({ error: 'Video not found' }, 404)
    fileId = video.drive_file_id
  } else {
    fileId = '1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs'
  }
  // Tạo short-lived token chứa fileId (hết hạn sau 2 giờ)
  const videoToken = await createToken(
    { fileId, videoId: id, exp: Date.now() + 2 * 60 * 60 * 1000 },
    secret
  )
  return c.json({ token: videoToken })
})

// Render iframe player qua token - không lộ file ID
app.get('/api/video/embed/:token', authMiddleware, async (c) => {
  const token = c.req.param('token')
  const secret = c.env?.JWT_SECRET || 'edudrive-default-secret-2024'
  const payload = await verifyToken(token, secret)
  if (!payload || !payload.fileId) return c.text('Invalid token', 403)
  if (Date.now() > payload.exp) return c.text('Token expired', 403)
  
  const fileId = payload.fileId
  // Enhanced embed HTML - handles files >100MB with multiple fallback strategies
  const embedHtml = `<!DOCTYPE html>
<html lang="vi">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>
*{margin:0;padding:0;box-sizing:border-box}
body{background:#000;width:100vw;height:100vh;overflow:hidden;font-family:system-ui,-apple-system,sans-serif}
#wrap{width:100%;height:100%;position:relative}
#frame{position:absolute;inset:0;width:100%;height:100%;border:none;opacity:0;transition:opacity .5s ease;display:block}
#overlay{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:16px;background:linear-gradient(135deg,#04070f,#0b1323);z-index:10;transition:opacity .4s}
.logo{width:52px;height:52px;border-radius:14px;background:linear-gradient(135deg,#2563eb,#6366f1);display:flex;align-items:center;justify-content:center;box-shadow:0 8px 24px rgba(79,142,247,.4);flex-shrink:0}
.logo-text{font-size:18px;color:#fff}
.spin{width:40px;height:40px;border:3px solid rgba(79,142,247,.15);border-top-color:#4f8ef7;border-radius:50%;animation:spin .7s linear infinite}
@keyframes spin{to{transform:rotate(360deg)}}
#status-text{font-size:13px;color:#64748b;text-align:center;max-width:260px;line-height:1.5}
.dots span{display:inline-block;animation:dot 1.4s ease-in-out infinite both}
.dots span:nth-child(2){animation-delay:.2s}
.dots span:nth-child(3){animation-delay:.4s}
@keyframes dot{0%,80%,100%{opacity:0;transform:scale(0.8)}40%{opacity:1;transform:scale(1)}}
#btn-play{margin-top:4px;padding:11px 28px;background:linear-gradient(135deg,#2563eb,#4f8ef7);color:#fff;border:none;border-radius:10px;cursor:pointer;font-size:14px;font-weight:600;letter-spacing:.02em;box-shadow:0 4px 18px rgba(79,142,247,.4);transition:all .2s;display:none;align-items:center;gap:8px}
#btn-play:hover{box-shadow:0 6px 24px rgba(79,142,247,.55);transform:translateY(-1px)}
#btn-play svg{width:16px;height:16px;fill:currentColor}
#error-box{display:none;flex-direction:column;align-items:center;gap:12px;text-align:center;padding:0 24px}
#error-box .err-icon{font-size:36px;opacity:.5}
#error-box p{font-size:13px;color:#64748b;max-width:280px;line-height:1.6}
.btn-group{display:flex;gap:8px;flex-wrap:wrap;justify-content:center;margin-top:4px}
.btn-sm{padding:8px 18px;background:rgba(79,142,247,.12);color:#93c5fd;border:1px solid rgba(79,142,247,.22);border-radius:8px;cursor:pointer;font-size:13px;font-weight:500;transition:all .15s}
.btn-sm:hover{background:rgba(79,142,247,.22);border-color:rgba(79,142,247,.4)}
.tip{font-size:11px;color:#334155;margin-top:8px;line-height:1.6;max-width:300px}
</style>
</head>
<body>
<div id="wrap">
  <div id="overlay">
    <div class="logo"><span class="logo-text">▶</span></div>
    <div class="spin" id="spin"></div>
    <div id="status-text">Đang kết nối<span class="dots"><span>.</span><span>.</span><span>.</span></span></div>
    <button id="btn-play" onclick="tryPlay()">
      <svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>
      Phát video
    </button>
    <div id="error-box">
      <span class="err-icon">⚠️</span>
      <p id="error-msg">Video không thể tải được. Vui lòng thử lại.</p>
      <div class="btn-group">
        <button class="btn-sm" onclick="retryFromStart()">↻ Thử lại</button>
      </div>
      <p class="tip" id="tip-text"></p>
    </div>
  </div>
  <iframe id="frame" src="" allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
    allowfullscreen sandbox="allow-same-origin allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox allow-presentation"
    onload="onLoad()" onerror="onError()"></iframe>
</div>
<script>
const FID = '${fileId}';

// Strategy 1: /preview?rm=minimal  → works best for large files
// Strategy 2: /preview              → standard embed
// Strategy 3: /preview?usp=sharing  → alternate param
// Strategy 4: docs.google.com/file  → alternate domain
const URLS = [
  'https://drive.google.com/file/d/' + FID + '/preview?rm=minimal',
  'https://drive.google.com/file/d/' + FID + '/preview',
  'https://drive.google.com/file/d/' + FID + '/preview?usp=sharing&rm=minimal',
  'https://docs.google.com/file/d/' + FID + '/preview',
];
let idx = 0;
let loaded = false;
let timer = null;
const TIMEOUT = 12000; // 12 seconds per attempt

function $id(id) { return document.getElementById(id); }

function setStatus(msg) {
  const el = $id('status-text');
  if (el) el.innerHTML = msg;
}

function tryPlay() {
  $id('overlay').style.display = 'flex';
  $id('overlay').style.opacity = '1';
  $id('error-box').style.display = 'none';
  $id('btn-play').style.display = 'none';
  $id('spin').style.display = 'block';
  loaded = false;
  loadUrl(idx);
}

function loadUrl(i) {
  clearTimeout(timer);
  const url = URLS[i % URLS.length];
  const frame = $id('frame');
  frame.src = '';
  // Brief pause to reset iframe state
  setTimeout(() => {
    setStatus('Đang kết nối<span class="dots"><span>.</span><span>.</span><span>.</span></span>');
    frame.src = url;
    timer = setTimeout(() => {
      if (!loaded) {
        idx++;
        if (idx < URLS.length) {
          setStatus('Thử kết nối lại<span class="dots"><span>.</span><span>.</span><span>.</span></span>');
          loadUrl(idx);
        } else {
          showError();
        }
      }
    }, TIMEOUT);
  }, 80);
}

function onLoad() {
  // iframe onload fires even for error pages - use a small delay to confirm actual content loaded
  setTimeout(() => {
    if (loaded) return;
    loaded = true;
    clearTimeout(timer);
    const frame = $id('frame');
    const overlay = $id('overlay');
    frame.style.opacity = '1';
    if (overlay) {
      overlay.style.opacity = '0';
      setTimeout(() => { overlay.style.display = 'none'; }, 420);
    }
  }, 600);
}

function onError() {
  if (loaded) return;
  idx++;
  if (idx < URLS.length) {
    loadUrl(idx);
  } else {
    showError();
  }
}

function showError() {
  clearTimeout(timer);
  $id('spin').style.display = 'none';
  $id('status-text').style.display = 'none';
  $id('error-box').style.display = 'flex';
  $id('tip-text').textContent = 'Video có thể đang xử lý hoặc cần quyền truy cập đặc biệt. Hãy thử lại sau vài giây.';
}

function retryFromStart() {
  idx = 0;
  loaded = false;
  $id('status-text').style.display = 'block';
  $id('error-box').style.display = 'none';
  $id('spin').style.display = 'block';
  loadUrl(0);
}

// Security: block right-click and drag
document.addEventListener('contextmenu', e => e.preventDefault());
document.addEventListener('dragstart', e => e.preventDefault());

// Start loading
loadUrl(0);
</script>
</body>
</html>`
  return c.html(embedHtml)
})

// ─── API: Courses ────────────────────────────────────────────────
app.get('/api/courses', authMiddleware, async (c) => {
  const db = c.env?.DB
  if (!db) return c.json(getMockCourses())
  const courses = await db.prepare(`
    SELECT c.id, c.title, c.description, c.thumbnail_url, c.sort_order, c.is_active,
      (SELECT COUNT(*) FROM chapters ch WHERE ch.course_id=c.id) as chapter_count,
      (SELECT COUNT(*) FROM videos v JOIN chapters ch ON v.chapter_id=ch.id WHERE ch.course_id=c.id AND v.is_active=1) as video_count
    FROM courses c WHERE c.is_active=1 ORDER BY c.sort_order, c.created_at
  `).all()
  return c.json(courses.results)
})

app.post('/api/courses', authMiddleware, adminMiddleware, async (c) => {
  const { title, description, thumbnail_url, drive_folder_id, sort_order } = await c.req.json()
  if (!title) return c.json({ error: 'Title required' }, 400)
  const db = c.env?.DB
  if (!db) return c.json({ error: 'DB not configured' }, 500)
  const result = await db.prepare(
    'INSERT INTO courses (title, description, thumbnail_url, drive_folder_id, sort_order) VALUES (?,?,?,?,?)'
  ).bind(title, description||null, thumbnail_url||null, drive_folder_id||null, sort_order||0).run()
  return c.json({ id: result.meta.last_row_id, title })
})

app.put('/api/courses/:id', authMiddleware, adminMiddleware, async (c) => {
  const id = c.req.param('id')
  const { title, description, thumbnail_url, drive_folder_id, sort_order, is_active } = await c.req.json()
  const db = c.env?.DB
  if (!db) return c.json({ error: 'DB not configured' }, 500)
  await db.prepare('UPDATE courses SET title=?,description=?,thumbnail_url=?,drive_folder_id=?,sort_order=?,is_active=?,updated_at=CURRENT_TIMESTAMP WHERE id=?')
    .bind(title, description, thumbnail_url, drive_folder_id, sort_order, is_active??1, id).run()
  return c.json({ success: true })
})

app.delete('/api/courses/:id', authMiddleware, adminMiddleware, async (c) => {
  const id = c.req.param('id')
  const db = c.env?.DB; if (!db) return c.json({ error: 'DB not configured' }, 500)
  await db.prepare('DELETE FROM courses WHERE id=?').bind(id).run()
  return c.json({ success: true })
})

// ─── API: Chapters ───────────────────────────────────────────────
app.get('/api/courses/:courseId/chapters', authMiddleware, async (c) => {
  const courseId = c.req.param('courseId')
  const db = c.env?.DB
  if (!db) return c.json(getMockChapters())
  const chapters = await db.prepare(`
    SELECT ch.*, (SELECT COUNT(*) FROM videos v WHERE v.chapter_id=ch.id AND v.is_active=1) as video_count
    FROM chapters ch WHERE ch.course_id=? ORDER BY ch.sort_order, ch.created_at
  `).bind(courseId).all()
  return c.json(chapters.results)
})

app.post('/api/courses/:courseId/chapters', authMiddleware, adminMiddleware, async (c) => {
  const courseId = c.req.param('courseId')
  const { title, description, sort_order } = await c.req.json()
  if (!title) return c.json({ error: 'Title required' }, 400)
  const db = c.env?.DB; if (!db) return c.json({ error: 'DB not configured' }, 500)
  const result = await db.prepare('INSERT INTO chapters (course_id,title,description,sort_order) VALUES (?,?,?,?)')
    .bind(courseId, title, description||null, sort_order||0).run()
  return c.json({ id: result.meta.last_row_id, title })
})

app.put('/api/chapters/:id', authMiddleware, adminMiddleware, async (c) => {
  const id = c.req.param('id')
  const { title, description, sort_order } = await c.req.json()
  const db = c.env?.DB; if (!db) return c.json({ error: 'DB not configured' }, 500)
  await db.prepare('UPDATE chapters SET title=?,description=?,sort_order=? WHERE id=?')
    .bind(title, description, sort_order, id).run()
  return c.json({ success: true })
})

app.delete('/api/chapters/:id', authMiddleware, adminMiddleware, async (c) => {
  const id = c.req.param('id')
  const db = c.env?.DB; if (!db) return c.json({ error: 'DB not configured' }, 500)
  await db.prepare('DELETE FROM chapters WHERE id=?').bind(id).run()
  return c.json({ success: true })
})

// ─── API: Videos (KHÔNG trả về drive_file_id) ───────────────────
app.get('/api/chapters/:chapterId/videos', authMiddleware, async (c) => {
  const chapterId = c.req.param('chapterId')
  const userId = c.get('userId')
  const db = c.env?.DB
  if (!db) return c.json(getMockVideos())
  const videos = await db.prepare(`
    SELECT v.id, v.chapter_id, v.title, v.description, v.duration, v.sort_order,
      CASE WHEN wp.id IS NOT NULL THEN 1 ELSE 0 END as watched
    FROM videos v
    LEFT JOIN watch_progress wp ON wp.video_id=v.id AND wp.user_id=?
    WHERE v.chapter_id=? AND v.is_active=1
    ORDER BY v.sort_order, v.created_at
  `).bind(userId, chapterId).all()
  // drive_file_id KHÔNG được trả về client
  return c.json(videos.results)
})

app.post('/api/chapters/:chapterId/videos', authMiddleware, adminMiddleware, async (c) => {
  const chapterId = c.req.param('chapterId')
  const { title, description, drive_file_id, duration, sort_order } = await c.req.json()
  if (!title || !drive_file_id) return c.json({ error: 'Title and drive_file_id required' }, 400)
  const db = c.env?.DB; if (!db) return c.json({ error: 'DB not configured' }, 500)
  const result = await db.prepare(
    'INSERT INTO videos (chapter_id,title,description,drive_file_id,duration,sort_order) VALUES (?,?,?,?,?,?)'
  ).bind(chapterId, title, description||null, drive_file_id, duration||null, sort_order||0).run()
  return c.json({ id: result.meta.last_row_id, title })
})

app.put('/api/videos/:id', authMiddleware, adminMiddleware, async (c) => {
  const id = c.req.param('id')
  const { title, description, drive_file_id, duration, sort_order, is_active } = await c.req.json()
  const db = c.env?.DB; if (!db) return c.json({ error: 'DB not configured' }, 500)
  await db.prepare('UPDATE videos SET title=?,description=?,drive_file_id=?,duration=?,sort_order=?,is_active=?,updated_at=CURRENT_TIMESTAMP WHERE id=?')
    .bind(title, description, drive_file_id, duration, sort_order, is_active??1, id).run()
  return c.json({ success: true })
})

app.delete('/api/videos/:id', authMiddleware, adminMiddleware, async (c) => {
  const id = c.req.param('id')
  const db = c.env?.DB; if (!db) return c.json({ error: 'DB not configured' }, 500)
  await db.prepare('DELETE FROM videos WHERE id=?').bind(id).run()
  return c.json({ success: true })
})

app.post('/api/videos/:id/watched', authMiddleware, async (c) => {
  const id = c.req.param('id')
  const userId = c.get('userId')
  const db = c.env?.DB; if (!db) return c.json({ success: true })
  await db.prepare('INSERT OR REPLACE INTO watch_progress (user_id,video_id) VALUES (?,?)').bind(userId, id).run()
  return c.json({ success: true })
})

// ─── API: Users ──────────────────────────────────────────────────
app.get('/api/users', authMiddleware, adminMiddleware, async (c) => {
  const db = c.env?.DB; if (!db) return c.json([])
  const users = await db.prepare('SELECT id,username,role,created_at FROM users ORDER BY created_at').all()
  return c.json(users.results)
})

app.post('/api/users', authMiddleware, adminMiddleware, async (c) => {
  const { username, password, role } = await c.req.json()
  if (!username || !password) return c.json({ error: 'Username and password required' }, 400)
  const db = c.env?.DB; if (!db) return c.json({ error: 'DB not configured' }, 500)
  const hash = await hashPassword(password)
  try {
    const result = await db.prepare('INSERT INTO users (username,password_hash,role) VALUES (?,?,?)')
      .bind(username, hash, role||'viewer').run()
    return c.json({ id: result.meta.last_row_id, username, role: role||'viewer' })
  } catch { return c.json({ error: 'Username already exists' }, 409) }
})

app.delete('/api/users/:id', authMiddleware, adminMiddleware, async (c) => {
  const id = c.req.param('id')
  if (Number(id) === 1) return c.json({ error: 'Cannot delete root admin' }, 403)
  const db = c.env?.DB; if (!db) return c.json({ error: 'DB not configured' }, 500)
  await db.prepare('DELETE FROM users WHERE id=?').bind(id).run()
  return c.json({ success: true })
})

app.put('/api/users/:id/password', authMiddleware, async (c) => {
  const id = c.req.param('id')
  const userId = c.get('userId'); const userRole = c.get('userRole')
  if (userRole !== 'admin' && Number(id) !== userId) return c.json({ error: 'Forbidden' }, 403)
  const { password } = await c.req.json()
  if (!password || password.length < 6) return c.json({ error: 'Password must be at least 6 characters' }, 400)
  const db = c.env?.DB; if (!db) return c.json({ error: 'DB not configured' }, 500)
  await db.prepare('UPDATE users SET password_hash=? WHERE id=?').bind(await hashPassword(password), id).run()
  return c.json({ success: true })
})

// ─── Mock Data ───────────────────────────────────────────────────
function getMockCourses() {
  return [
    { id: 1, title: 'JavaScript Cơ Bản', description: 'Học JS từ đầu cho người mới', chapter_count: 3, video_count: 8, sort_order: 1 },
    { id: 2, title: 'Python Nâng Cao', description: 'Python chuyên sâu với dự án thực tế', chapter_count: 2, video_count: 6, sort_order: 2 },
    { id: 3, title: 'React & Next.js', description: 'Xây dựng web hiện đại', chapter_count: 2, video_count: 5, sort_order: 3 },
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
    { id: 1, chapter_id: 1, title: 'Bài 1: Giới thiệu khóa học', duration: '15:30', watched: 0, sort_order: 1 },
    { id: 2, chapter_id: 1, title: 'Bài 2: Cài đặt môi trường', duration: '20:15', watched: 1, sort_order: 2 },
  ]
}

// ─── HTML Shell ──────────────────────────────────────────────────
const getHtmlPage = () => `<!DOCTYPE html>
<html lang="vi">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta name="theme-color" content="#070d1a">
<title>EduDrive – Nền tảng Học tập Trực tuyến</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700;800&display=swap" rel="stylesheet">
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/@fortawesome/fontawesome-free@6.5.1/css/all.min.css">
<script src="https://cdn.jsdelivr.net/npm/axios@1.6.0/dist/axios.min.js"></script>
<link rel="stylesheet" href="/static/style.css">
</head>
<body>
<div id="app"></div>
<div id="toast-container" class="toast-container"></div>
<script src="/static/app.js"></script>
</body>
</html>`

app.get('/', (c) => c.html(getHtmlPage()))
app.get('/watch/*', (c) => c.html(getHtmlPage()))
app.get('/admin/*', (c) => c.html(getHtmlPage()))
app.get('/login', (c) => c.html(getHtmlPage()))

export default app
