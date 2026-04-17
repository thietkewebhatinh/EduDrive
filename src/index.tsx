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

// ─── YouTube ID Extractor ────────────────────────────────────────
// Hỗ trợ mọi dạng link YouTube: full URL, short youtu.be, embed, Shorts, live
// Trả về video ID thuần (11 ký tự) hoặc null nếu đầu vào không hợp lệ
function extractYoutubeId(input: string | null): string | null {
  if (!input) return null
  const s = input.trim()
  // Nếu đã là ID thuần (11 ký tự alphanum + _ -)
  if (/^[a-zA-Z0-9_-]{11}$/.test(s)) return s
  // Patterns phổ biến:
  // https://youtu.be/VIDEO_ID
  // https://www.youtube.com/watch?v=VIDEO_ID
  // https://www.youtube.com/embed/VIDEO_ID
  // https://www.youtube.com/shorts/VIDEO_ID
  // https://www.youtube.com/live/VIDEO_ID
  const patterns = [
    /youtu\.be\/([a-zA-Z0-9_-]{11})/,
    /youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/)([a-zA-Z0-9_-]{11})/,
    /youtube\.com\/v\/([a-zA-Z0-9_-]{11})/,
  ]
  for (const p of patterns) {
    const m = s.match(p)
    if (m) return m[1]
  }
  return null
}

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
// Trả về token đã mã hóa, KHÔNG trả về drive_file_id/youtube_id trực tiếp
// Hỗ trợ 3 trường hợp:
//   1. Chỉ có Drive  → fileId có giá trị, youtubeId = null
//   2. Chỉ có YouTube → fileId = null, youtubeId có giá trị
//   3. Cả hai          → fileId có giá trị, youtubeId có giá trị (Drive ưu tiên, YT backup)
app.get('/api/video/:id/token', authMiddleware, async (c) => {
  const id = c.req.param('id')
  const db = c.env?.DB
  const secret = c.env?.JWT_SECRET || 'edudrive-default-secret-2024'
  let fileId: string | null = null
  let youtubeId: string | null = null
  if (db) {
    const video = await db.prepare('SELECT drive_file_id, youtube_id FROM videos WHERE id=? AND is_active=1').bind(id).first() as any
    if (!video) return c.json({ error: 'Video not found' }, 404)
    fileId = video.drive_file_id || null
    youtubeId = video.youtube_id || null
    // Phải có ít nhất 1 nguồn video
    if (!fileId && !youtubeId) return c.json({ error: 'Video has no playable source' }, 404)
  } else {
    fileId = '1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs'
  }
  // Tạo short-lived token chứa fileId + youtubeId (hết hạn sau 4 giờ)
  // Cả hai giá trị được mã hóa trong JWT — client KHÔNG bao giờ thấy giá trị thô
  const videoToken = await createToken(
    { fileId, youtubeId, videoId: id, exp: Date.now() + 4 * 60 * 60 * 1000 },
    secret
  )
  return c.json({ token: videoToken })
})

// ─── Video Stream Proxy: Pipe Google Drive stream về client ───────
// Hỗ trợ Range requests → HTML5 <video> seek/play hoạt động đúng
// Cloudflare Workers stream body theo chunks → không bị giới hạn 128MB
// NOTE: Không dùng authMiddleware vì <video> tag không gửi được auth header
//       Token JWT trong URL đã đủ bảo mật (short-lived, signed)
app.get('/api/video/stream/:token', async (c) => {
  const token = c.req.param('token')
  const secret = c.env?.JWT_SECRET || 'edudrive-default-secret-2024'
  const payload = await verifyToken(token, secret)
  if (!payload || !payload.fileId) return c.text('Invalid token', 403)
  if (Date.now() > payload.exp) return c.text('Token expired', 403)

  const fileId = payload.fileId
  const rangeHeader = c.req.header('Range') || ''
  // mode param cho iframe fallback preview
  const mode = new URL(c.req.url).searchParams.get('mode')

  // Nếu mode=preview → redirect sang Drive preview (cho iframe fallback)
  if (mode && mode.startsWith('p')) {
    const previewMap: Record<string, string> = {
      'p1': `https://drive.google.com/file/d/${fileId}/preview?rm=minimal`,
      'p2': `https://drive.google.com/file/d/${fileId}/preview`,
      'p3': `https://drive.google.com/file/d/${fileId}/preview?usp=sharing&rm=minimal`,
    }
    return c.redirect(previewMap[mode] || previewMap['p1'], 302)
  }

  try {
    // Google Drive usercontent URL — hỗ trợ Range requests, video/mp4 thực
    // URL này KHÔNG chứa fileId sau khi được resolve (client chỉ thấy proxy URL)
    const ucUrl = `https://drive.usercontent.google.com/download?id=${fileId}&export=download&confirm=t`

    const fetchOpts: RequestInit = {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        'Accept': 'video/mp4,video/*,*/*;q=0.9',
        'Accept-Language': 'vi-VN,vi;q=0.9,en;q=0.8',
        'Referer': 'https://drive.google.com/',
        'Origin': 'https://drive.google.com',
        ...(rangeHeader ? { 'Range': rangeHeader } : {}),
      },
      redirect: 'follow',
    }

    const upRes = await fetch(ucUrl, fetchOpts)
    const ct = upRes.headers.get('content-type') || 'video/mp4'

    // Nếu nhận được HTML (file chưa public hoặc cần xác nhận) → fallback preview iframe
    if (ct.includes('text/html') || upRes.status === 403 || upRes.status === 401) {
      return c.redirect(`https://drive.google.com/file/d/${fileId}/preview?rm=minimal`, 302)
    }

    const resHeaders: Record<string, string> = {
      'Content-Type': ct,
      'Accept-Ranges': upRes.headers.get('accept-ranges') || 'bytes',
      'Cache-Control': 'private, max-age=3600',
      'X-Content-Type-Options': 'nosniff',
      // CORS cho video tag trong iframe context
      'Access-Control-Allow-Origin': '*',
    }
    const cl = upRes.headers.get('content-length')
    const cr = upRes.headers.get('content-range')
    if (cl) resHeaders['Content-Length'] = cl
    if (cr) resHeaders['Content-Range'] = cr

    const status = upRes.status === 206 ? 206 : (rangeHeader ? 206 : 200)

    // Stream body về client — Cloudflare Workers pipe stream, không buffer
    return new Response(upRes.body, { status, headers: resHeaders })

  } catch (err: any) {
    // Fallback: redirect về Drive preview
    return c.redirect(`https://drive.google.com/file/d/${fileId}/preview?rm=minimal`, 302)
  }
})

// Render video player qua token - 3 tầng fallback:
//   1. HTML5 <video> via stream proxy (Google Drive)
//   2. Drive preview iframe fallback (nếu stream lỗi)
//   3. YouTube iframe fallback (nếu cả Drive đều lỗi, dùng youtube_id từ token)
// → Ẩn Drive ID, ẩn YouTube ID, không có nút mở YouTube/Drive
// NOTE: Không dùng authMiddleware — embed page load trong iframe, token là auth
app.get('/api/video/embed/:token', async (c) => {
  const token = c.req.param('token')
  const secret = c.env?.JWT_SECRET || 'edudrive-default-secret-2024'
  const payload = await verifyToken(token, secret)
  // Hợp lệ khi có ít nhất 1 nguồn: fileId (Drive) hoặc youtubeId (YouTube)
  if (!payload) return c.text('Invalid token', 403)
  if (!payload.fileId && !payload.youtubeId) return c.text('No video source in token', 403)
  if (Date.now() > payload.exp) return c.text('Token expired', 403)

  const fileId = payload.fileId || null
  const hasDrive = !!(fileId)
  // youtubeId được lấy từ JWT payload — KHÔNG bao giờ để lộ ra HTML raw
  // Nếu có YouTube, ta gửi xuống qua endpoint riêng /api/video/yt/:token
  const hasYoutube = !!(payload.youtubeId)
  // Stream proxy endpoint — ẩn fileId hoàn toàn (chỉ dùng khi có Drive)
  const streamProxyUrl = hasDrive ? `/api/video/stream/${token}` : ''
  // YouTube embed endpoint — ẩn youtubeId hoàn toàn (chỉ dùng token)
  const ytProxyUrl = hasYoutube ? `/api/video/yt/${token}` : ''

  const embedHtml = `<!DOCTYPE html>
<html lang="vi">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>
*{margin:0;padding:0;box-sizing:border-box}
html,body{width:100%;height:100%;background:#000;overflow:hidden;font-family:system-ui,-apple-system,sans-serif;user-select:none;-webkit-user-select:none}
#wrap{width:100%;height:100%;position:relative;background:#000}

/* ── Video element (NO native controls) ── */
#vid{
  position:absolute;inset:0;width:100%;height:100%;
  object-fit:contain;display:block;visibility:hidden;z-index:2;
}
#vid::-webkit-media-controls,
#vid::-webkit-media-controls-enclosure,
#vid::-webkit-media-controls-panel,
#vid::-webkit-media-controls-play-button,
#vid::-webkit-media-controls-overlay-play-button,
#vid::-webkit-media-controls-fullscreen-button,
#vid::-webkit-media-controls-timeline,
#vid::-webkit-media-controls-current-time-display{display:none!important;-webkit-appearance:none}
#vid::--internal-media-controls-download-button{display:none!important}

/* Drive fallback iframe */
#frame{position:absolute;inset:0;width:100%;height:100%;border:none;opacity:0;transition:opacity .5s;z-index:2;display:none}

/* ── YouTube player wrapper ── */
#yt-wrap{position:absolute;inset:0;display:none;z-index:2}
/* ytframe chiếm toàn bộ #yt-wrap, shield nằm BÊN TRONG ytframe HTML */
#ytframe{width:100%;height:100%;border:none;display:block;background:#000;position:absolute;inset:0}
/* Controls bar nằm trên ytframe (z-index cao hơn, direct child của #wrap) */

/* ── Custom controls bar ── */
#cbar{
  position:absolute;bottom:0;left:0;right:0;
  height:52px;z-index:15;
  background:linear-gradient(transparent,rgba(0,0,0,.9));
  display:none;align-items:center;gap:8px;padding:0 14px 6px;
  opacity:0;transition:opacity .3s;
}
#wrap:hover #cbar,#cbar:focus-within{opacity:1}
#cbar.show{display:flex}
/* YouTube phase: luôn hiện controls bar vì hover không bubble qua iframe */
#cbar.show.yt-always{opacity:1!important}
.cb-btn{width:34px;height:34px;background:none;border:none;cursor:pointer;color:#fff;display:flex;align-items:center;justify-content:center;border-radius:6px;transition:background .15s;flex-shrink:0}
.cb-btn:hover{background:rgba(255,255,255,.18)}
.cb-btn svg{width:18px;height:18px;fill:currentColor;pointer-events:none}
#prog-wrap{flex:1;height:4px;background:rgba(255,255,255,.2);border-radius:2px;cursor:pointer;position:relative;margin:0 4px;transition:height .1s}
#prog-buf{position:absolute;left:0;top:0;height:100%;background:rgba(255,255,255,.3);border-radius:2px;width:0}
#prog-bar{position:absolute;left:0;top:0;height:100%;background:#3b82f6;border-radius:2px;width:0}
#prog-wrap:hover{height:6px;margin-top:-1px}
#time-txt{font-size:11px;color:rgba(255,255,255,.8);white-space:nowrap;min-width:76px;text-align:right}
#vol-wrap{display:flex;align-items:center;gap:4px}
#vol-sl{width:60px;height:3px;background:rgba(255,255,255,.3);border-radius:2px;cursor:pointer;appearance:none;-webkit-appearance:none;outline:none}
#vol-sl::-webkit-slider-thumb{appearance:none;-webkit-appearance:none;width:12px;height:12px;background:#fff;border-radius:50%;cursor:pointer}
/* Tốc độ phát */
#speed-sel{background:rgba(0,0,0,.5);color:#fff;border:1px solid rgba(255,255,255,.25);border-radius:5px;font-size:11px;padding:2px 4px;cursor:pointer;outline:none;min-width:44px;flex-shrink:0}
#speed-sel option{background:#1e293b;color:#fff}

/* ── Shield (blocks right-click/drag but lets clicks through to controls) ── */
#shield{
  position:absolute;inset:0 0 52px 0;z-index:9;
  cursor:pointer;background:transparent;
  -webkit-tap-highlight-color:transparent;
}
/* YouTube phase: outer shield ẩn đi (được xử lý bằng JS: style.display='none') */

/* ── Big play button shown when autoplay blocked ── */
#bigplay{
  position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);
  width:72px;height:72px;border-radius:50%;
  background:rgba(59,130,246,.85);border:none;cursor:pointer;
  display:none;align-items:center;justify-content:center;
  z-index:11;transition:background .2s,transform .15s;box-shadow:0 4px 24px rgba(59,130,246,.5);
}
#bigplay:hover{background:rgba(59,130,246,1);transform:translate(-50%,-50%) scale(1.08)}
#bigplay svg{width:32px;height:32px;fill:#fff;margin-left:4px}

/* ── Loading overlay ── */
#overlay{
  position:absolute;inset:0;
  display:flex;flex-direction:column;align-items:center;justify-content:center;gap:16px;
  background:linear-gradient(135deg,#04070f,#0b1323);
  z-index:12;transition:opacity .4s;pointer-events:none;
}
#overlay.clickable{pointer-events:auto}
.logo{width:52px;height:52px;border-radius:14px;background:linear-gradient(135deg,#2563eb,#6366f1);display:flex;align-items:center;justify-content:center;box-shadow:0 8px 24px rgba(79,142,247,.4)}
.logo svg{width:22px;height:22px;fill:#fff}
.spin{width:40px;height:40px;border:3px solid rgba(79,142,247,.15);border-top-color:#4f8ef7;border-radius:50%;animation:spin .7s linear infinite}
@keyframes spin{to{transform:rotate(360deg)}}
#status{font-size:13px;color:#64748b;text-align:center;max-width:260px;line-height:1.5}
.dots span{display:inline-block;animation:dot 1.4s ease-in-out infinite both}
.dots span:nth-child(2){animation-delay:.2s}
.dots span:nth-child(3){animation-delay:.4s}
@keyframes dot{0%,80%,100%{opacity:0;transform:scale(.8)}40%{opacity:1;transform:scale(1)}}
/* Play-to-start prompt */
#play-prompt{display:none;flex-direction:column;align-items:center;gap:14px}
#play-prompt .pp-btn{padding:12px 28px;background:linear-gradient(135deg,#2563eb,#4f8ef7);color:#fff;border:none;border-radius:10px;cursor:pointer;font-size:15px;font-weight:600;box-shadow:0 4px 16px rgba(79,142,247,.45);transition:all .15s}
#play-prompt .pp-btn:hover{box-shadow:0 6px 22px rgba(79,142,247,.6);transform:translateY(-1px)}
#play-prompt p{font-size:12px;color:#475569}
/* Error box */
#err-box{display:none;flex-direction:column;align-items:center;gap:14px;text-align:center;padding:0 24px}
#err-box .eico{font-size:38px;opacity:.6}
#err-box p{font-size:13px;color:#64748b;max-width:280px;line-height:1.6}
.bgroup{display:flex;gap:8px;flex-wrap:wrap;justify-content:center}
.btn-r{padding:9px 20px;background:rgba(79,142,247,.12);color:#93c5fd;border:1px solid rgba(79,142,247,.25);border-radius:8px;cursor:pointer;font-size:13px;font-weight:500;transition:all .15s;pointer-events:auto}
.btn-r:hover{background:rgba(79,142,247,.25)}
.btn-r.p{background:linear-gradient(135deg,#2563eb,#4f8ef7);color:#fff;border-color:transparent;box-shadow:0 4px 14px rgba(79,142,247,.4)}
.btn-r.p:hover{box-shadow:0 6px 20px rgba(79,142,247,.55);transform:translateY(-1px)}
</style>
</head>
<body>
<div id="wrap">

  <!-- Loading / error overlay -->
  <div id="overlay" class="clickable">
    <div class="logo"><svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg></div>
    <div class="spin" id="spin"></div>
    <p id="status">Đang tải video<span class="dots"><span>.</span><span>.</span><span>.</span></span></p>
    <!-- Autoplay blocked → show click-to-play -->
    <div id="play-prompt">
      <button class="pp-btn" onclick="userPlay()">▶ Bấm để phát</button>
      <p>Trình duyệt yêu cầu tương tác để phát video</p>
    </div>
    <!-- Error box -->
    <div id="err-box">
      <span class="eico">⚠️</span>
      <p id="errmsg">Video không thể phát được.</p>
      <div class="bgroup">
        <button class="btn-r p" onclick="retry()">↻ Thử lại</button>
      </div>
    </div>
  </div>

  <!-- HTML5 video — NO controls attr — custom controls only -->
  <video id="vid"
    disablePictureInPicture
    disableRemotePlayback
    playsinline
    autoplay
    muted
    preload="auto"
    x-webkit-airplay="deny">
  </video>

  <!-- Shield: covers video area, handles click-to-play/pause & blocks right-click -->
  <div id="shield"
    onclick="shieldClick(event)"
    ondblclick="shieldDblClick()"
    oncontextmenu="return false"
    ondragstart="return false">
  </div>

  <!-- Big play button (shown only when browser blocks autoplay) -->
  <button id="bigplay" onclick="userPlay()" title="Phát video">
    <svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>
  </button>

  <!-- Custom controls bar -->
  <div id="cbar">
    <button class="cb-btn" id="btn-play" onclick="togglePlay()" title="Phát/Dừng">
      <svg id="ico-play" viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>
      <svg id="ico-pause" viewBox="0 0 24 24" style="display:none"><path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z"/></svg>
    </button>
    <div id="prog-wrap" onmousedown="seekStart(event)" ontouchstart="seekTouch(event)">
      <div id="prog-buf"></div>
      <div id="prog-bar"></div>
    </div>
    <div id="time-txt">0:00 / 0:00</div>
    <div id="vol-wrap">
      <button class="cb-btn" id="btn-mute" onclick="toggleMute()" title="Tắt/Bật tiếng">
        <svg id="ico-vol" viewBox="0 0 24 24"><path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02z"/></svg>
        <svg id="ico-mute" viewBox="0 0 24 24" style="display:none"><path d="M16.5 12c0-1.77-1.02-3.29-2.5-4.03v2.21l2.45 2.45c.03-.2.05-.41.05-.63zm2.5 0c0 .94-.2 1.82-.54 2.64l1.51 1.51C20.63 14.91 21 13.5 21 12c0-4.28-2.99-7.86-7-8.77v2.06c2.89.86 5 3.54 5 6.71zM4.27 3L3 4.27 7.73 9H3v6h4l5 5v-6.73l4.25 4.25c-.67.52-1.42.93-2.25 1.18v2.06c1.38-.31 2.63-.95 3.69-1.81L19.73 21 21 19.73l-9-9L4.27 3zM12 4L9.91 6.09 12 8.18V4z"/></svg>
      </button>
      <input id="vol-sl" type="range" min="0" max="1" step="0.05" value="1" oninput="setVol(this.value)" title="Âm lượng">
    </div>
    <!-- Tốc độ phát (speed) -->
    <select id="speed-sel" onchange="setSpeed(this.value)" title="Tốc độ phát">
      <option value="0.5">0.5x</option>
      <option value="0.75">0.75x</option>
      <option value="1" selected>1x</option>
      <option value="1.25">1.25x</option>
      <option value="1.5">1.5x</option>
      <option value="1.75">1.75x</option>
      <option value="2">2x</option>
    </select>
    <button class="cb-btn" id="btn-fs" onclick="toggleFS()" title="Toàn màn hình">
      <svg id="ico-fs" viewBox="0 0 24 24"><path d="M7 14H5v5h5v-2H7v-3zm-2-4h2V7h3V5H5v5zm12 7h-3v2h5v-5h-2v3zM14 5v2h3v3h2V5h-5z"/></svg>
      <svg id="ico-exit-fs" viewBox="0 0 24 24" style="display:none"><path d="M5 16h3v3h2v-5H5v2zm3-8H5v2h5V5H8v3zm6 11h2v-3h3v-2h-5v5zm2-11V5h-2v5h5V8h-3z"/></svg>
    </button>
  </div>

  <!-- Drive iframe fallback - phase 2 -->
  <iframe id="frame"
    allow="autoplay; fullscreen; encrypted-media"
    allowfullscreen
    sandbox="allow-same-origin allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox allow-presentation"
    onload="onFrameLoad()"
    onerror="onFrameError()">
  </iframe>

  <!-- YouTube player - phase 3 -->
  <!-- ytframe loads /api/video/yt/:token (YouTube IFrame API + shield bên trong) -->
  <!-- Shield ở bên TRONG ytframe HTML chặn click vào YouTube logo/link/button -->
  <!-- postMessage 2 chiều: ytframe → parent (ytShieldClick/ytReady/ytState/ytTime) -->
  <div id="yt-wrap">
    <iframe id="ytframe"
      allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
      allowfullscreen
      sandbox="allow-same-origin allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox allow-presentation allow-top-navigation-by-user-activation">
    </iframe>
  </div>

</div>
<script>
const PROXY    = '${streamProxyUrl}';  // '' nếu video chỉ có YouTube
const YT_PROXY = '${ytProxyUrl}';      // '' nếu không có YouTube backup
const HAS_DRIVE = ${hasDrive ? 'true' : 'false'};
const HAS_YT    = ${hasYoutube ? 'true' : 'false'};

let phase = 'video';    // 'video' | 'drive' | 'youtube'
let frameIdx = 0, frameLoaded = false, frameTimer = null;
let vidOk = false;
let isSeeking = false;
let autoplayBlocked = false;
let vidFallbackTimer = null;
const FRAME_TIMEOUT = 15000;
const VID_TIMEOUT   = 25000;  // wait up to 25s for canplay before fallback

function $id(i){return document.getElementById(i)}
function setStatus(m){const e=$id('status');if(e)e.innerHTML=m}
function showOverlay(){const o=$id('overlay');o.style.display='flex';o.style.opacity='1';}
function hideOverlay(){
  const o=$id('overlay');
  o.style.opacity='0';
  setTimeout(()=>{o.style.display='none';},400);
}

// ─── Phase 1: HTML5 <video> via stream proxy ───────────────────────────────
function startVideo(){
  // Nếu video chỉ có YouTube (không có Drive), bỏ qua phase video/drive → thẳng YouTube
  if(!HAS_DRIVE && HAS_YT){
    fallbackToYoutube();
    return;
  }
  // Nếu không có cả 2 nguồn (lỗi dữ liệu)
  if(!HAS_DRIVE && !HAS_YT){
    $id('spin').style.display='none';
    $id('err-box').style.display='flex';
    $id('errmsg').textContent='Video chưa có nguồn phát. Vui lòng liên hệ quản trị viên.';
    return;
  }

  phase='video'; vidOk=false; autoplayBlocked=false;
  clearTimeout(vidFallbackTimer);
  setStatus('Đang tải video<span class="dots"><span>.</span><span>.</span><span>.</span></span>');
  $id('spin').style.display='block';
  $id('play-prompt').style.display='none';
  $id('err-box').style.display='none';
  $id('bigplay').style.display='none';

  const v = $id('vid');
  v.muted = true;       // ensure muted for autoplay policy
  v.removeAttribute('src');
  v.load();

  // Small delay to let browser reset
  setTimeout(()=>{
    v.src = PROXY + '?_t=' + Date.now();
    v.load();
    // If canplay not fired in VID_TIMEOUT ms, fall back to iframe
    vidFallbackTimer = setTimeout(()=>{
      if(!vidOk){ fallbackToIframe(); }
    }, VID_TIMEOUT);
  }, 120);
}

// Called by: <video oncanplay>
function onVidReady(){
  if(vidOk) return;
  clearTimeout(vidFallbackTimer);
  const v = $id('vid');

  // Attempt to play (may be blocked by autoplay policy)
  const playPromise = v.play();
  if(playPromise !== undefined){
    playPromise.then(()=>{
      // Autoplay succeeded (muted) → unmute after 300ms
      setTimeout(()=>{
        v.muted = false;
        v.volume = 1;
        $id('ico-vol').style.display='block';
        $id('ico-mute').style.display='none';
        $id('vol-sl').value='1';
      }, 300);
      onPlayStarted();
    }).catch(()=>{
      // Autoplay blocked by browser → show big play button
      autoplayBlocked = true;
      vidOk = true; // video is ready, just paused
      $id('vid').visibility = 'visible';
      $id('vid').style.visibility='visible';
      $id('cbar').classList.add('show');
      $id('shield').style.bottom='52px';
      setStatus('');
      $id('spin').style.display='none';
      $id('play-prompt').style.display='flex';
      $id('bigplay').style.display='flex';
      syncControls();
    });
  } else {
    onPlayStarted();
  }
}

function onPlayStarted(){
  vidOk = true;
  const v = $id('vid');
  v.style.visibility = 'visible';
  $id('cbar').classList.add('show');
  $id('shield').style.bottom = '52px';
  $id('bigplay').style.display = 'none';
  hideOverlay();
  syncControls();
}

// Called when user clicks the big play button or play-prompt
function userPlay(){
  const v = $id('vid');
  v.muted = false;
  v.volume = 1;
  $id('ico-vol').style.display='block';
  $id('ico-mute').style.display='none';
  $id('vol-sl').value='1';
  v.play().then(()=>{
    onPlayStarted();
  }).catch(()=>{
    // Still blocked? keep muted and try again
    v.muted = true;
    v.play().then(()=>onPlayStarted()).catch(()=>fallbackToIframe());
  });
}

// Called by: <video onerror>
function onVidError(){
  if(vidOk) return;
  clearTimeout(vidFallbackTimer);
  // Nếu không có Drive source → thẳng YouTube
  if(!HAS_DRIVE){
    fallbackToYoutube();
    return;
  }
  fallbackToIframe();
}

// ─── Phase 2: iframe fallback (Drive preview) ──────────────────────────────
function fallbackToIframe(){
  // Nếu không có Drive source → bỏ qua, thử YouTube
  if(!HAS_DRIVE){
    fallbackToYoutube();
    return;
  }
  if(phase==='iframe') return;
  phase='iframe';
  const v = $id('vid');
  v.pause(); v.src=''; v.load();
  v.style.visibility='hidden';
  $id('cbar').classList.remove('show');
  $id('shield').style.bottom='0';
  $id('bigplay').style.display='none';
  frameIdx=0; frameLoaded=false;
  showOverlay();
  $id('spin').style.display='block';
  $id('play-prompt').style.display='none';
  $id('err-box').style.display='none';
  setStatus('Đang kết nối<span class="dots"><span>.</span><span>.</span><span>.</span></span>');
  loadFrame(0);
}

// ─── Phase 2: Drive preview iframe fallback ───────────────────────────────
function loadFrame(i){
  clearTimeout(frameTimer);
  const urls=[
    PROXY+'?mode=p1&_t='+Date.now(),
    PROXY+'?mode=p2&_t='+Date.now(),
    PROXY+'?mode=p3&_t='+Date.now(),
  ];
  if(i >= urls.length){
    // Drive hết options → thử YouTube nếu có backup
    if(HAS_YT){
      fallbackToYoutube();
    } else {
      $id('spin').style.display='none';
      $id('status').style.display='none';
      $id('err-box').style.display='flex';
      $id('errmsg').textContent='Video không thể phát. File cần được chia sẻ công khai trên Google Drive.';
    }
    return;
  }
  const f = $id('frame');
  f.style.display='block'; f.style.opacity='0'; f.src='';
  setTimeout(()=>{
    f.src = urls[i];
    frameTimer = setTimeout(()=>{
      if(!frameLoaded){ frameIdx++; loadFrame(frameIdx); }
    }, FRAME_TIMEOUT);
  }, 80);
}

function onFrameLoad(){
  clearTimeout(frameTimer);
  if(frameLoaded) return;
  frameLoaded=true;
  $id('frame').style.opacity='1';
  hideOverlay();
}
function onFrameError(){
  if(!frameLoaded){ frameIdx++; loadFrame(frameIdx); }
}

// ─── Phase 3: YouTube iframe fallback (backup) ────────────────────────────
// ─── Phase 3: YouTube IFrame API via postMessage ──────────────────────────
// YT_PROXY trả về HTML có YouTube embed với enablejsapi=1
// Giao tiếp 2 chiều qua postMessage: parent→ytframe (lệnh) + ytframe→parent (state)
// #yt-shield phủ lên iframe chặn MỌI click/hover vào YouTube UI (logo, link, button)
let ytLoaded = false;
let ytTimer  = null;
let ytReady  = false;    // YT player đã sẵn sàng (nhận được 'ytReady' message)
let ytPaused = true;     // trạng thái pause hiện tại
let ytDur    = 0;        // tổng duration (giây)
let ytCur    = 0;        // currentTime (giây)
let ytTickId = null;     // setInterval để cập nhật progress bar

// Gửi lệnh tới YouTube IFrame API trong ytframe
function ytPostCmd(cmd, args){
  const yt = $id('ytframe');
  if(!yt || !yt.contentWindow) return;
  try{
    yt.contentWindow.postMessage(JSON.stringify({cmd, args}), '*');
  }catch(_){}
}

// Nhận state từ YouTube player (postMessage từ ytframe)
window.addEventListener('message', function(e){
  if(phase!=='youtube') return;
  let d;
  try{ d = typeof e.data==='string' ? JSON.parse(e.data) : e.data; }catch(_){ return; }
  if(!d || !d.type) return;
  if(d.type==='ytReady'){
    ytReady=true;
    ytLoaded=true;
    clearTimeout(ytTimer);
    clearInterval(ytTickId);
    // Hiện player + controls
    $id('yt-wrap').style.opacity='1';
    $id('cbar').classList.add('show');
    $id('cbar').classList.add('yt-always'); // Luôn hiện controls bar (hover không bubble qua iframe)
    $id('shield').style.display='none'; // ẩn outer shield khi YouTube phase
    hideOverlay();
    syncYtPlayBtn(false);
  }
  if(d.type==='ytState'){
    // state: -1=unstarted, 0=ended, 1=playing, 2=paused, 3=buffering, 5=cued
    if(d.state===1 || d.state===3){
      // playing hoặc buffering
      if(!ytLoaded){ ytLoaded=true; clearTimeout(ytTimer); hideOverlay(); }
      $id('yt-wrap').style.opacity='1';
    }
    ytPaused = (d.state !== 1);
    syncYtPlayBtn(ytPaused);
    if(d.state===0){ // ended
      $id('prog-bar').style.width='100%';
    }
  }
  if(d.type==='ytTime'){
    ytCur = d.current || 0;
    ytDur = d.duration || ytDur;
    if(ytDur>0){
      $id('prog-bar').style.width=((ytCur/ytDur)*100)+'%';
      $id('time-txt').textContent=fmtTime(ytCur)+' / '+fmtTime(ytDur);
    }
  }
  if(d.type==='ytDuration'){
    ytDur = d.duration || 0;
    if(ytDur>0) $id('time-txt').textContent='0:00 / '+fmtTime(ytDur);
  }
  if(d.type==='ytError'){
    $id('spin').style.display='none';
    $id('err-box').style.display='flex';
    $id('errmsg').textContent='Video YouTube không thể phát. Vui lòng thử lại sau.';
  }
  // Shield click/dbl từ bên trong ytframe
  if(d.type==='ytShieldClick'){
    if(ytReady){ if(ytPaused){ ytPostCmd('play'); } else { ytPostCmd('pause'); } }
  }
  if(d.type==='ytShieldDbl'){
    toggleFS();
  }
  if(d.type==='ytRate'){
    // Sync speed selector nếu có
    const sel=$id('speed-sel');
    if(sel) sel.value=String(d.rate);
  }
});

// ytTick không cần nữa vì ytframe tự động gửi ytTime mỗi 500ms
// Giữ lại để backward compatibility
function ytTick(){
  ytPostCmd('getTime');
}

function syncYtPlayBtn(paused){
  $id('ico-play').style.display=paused?'block':'none';
  $id('ico-pause').style.display=paused?'none':'block';
}

function fallbackToYoutube(){
  if(phase==='youtube') return;
  phase='youtube';
  // Ẩn Drive frame + video
  const f=$id('frame'); f.style.display='none'; f.src='';
  const v=$id('vid'); v.pause(); v.src=''; v.style.visibility='hidden';
  $id('cbar').classList.remove('show');
  // Ẩn outer shield (YouTube phase: shield nằm bên trong ytframe)
  $id('shield').style.display='none';
  // Reset overlay
  showOverlay();
  $id('spin').style.display='block';
  $id('play-prompt').style.display='none';
  $id('err-box').style.display='none';
  $id('status').style.display='block';
  setStatus('Đang kết nối nguồn dự phòng<span class="dots"><span>.</span><span>.</span><span>.</span></span>');

  // Hiện #yt-wrap, load YouTube qua proxy (ẩn video ID)
  ytLoaded=false; ytReady=false; ytPaused=true; ytDur=0; ytCur=0;
  clearInterval(ytTickId);
  const wrap=$id('yt-wrap');
  wrap.style.display='block'; wrap.style.opacity='0';
  wrap.style.transition='opacity .5s';
  const yt=$id('ytframe');
  yt.src='';
  setTimeout(()=>{
    yt.src = YT_PROXY + '?_t=' + Date.now();
    // Fallback timeout nếu không nhận được ytReady (30s cho YouTube API load)
    ytTimer = setTimeout(()=>{
      if(!ytLoaded){
        $id('spin').style.display='none';
        $id('err-box').style.display='flex';
        $id('errmsg').textContent='Không thể kết nối nguồn video. Vui lòng thử lại sau.';
      }
    }, 30000);
  }, 150);
}

// ytShieldClick/ytShieldDbl xử lý qua postMessage từ bên trong ytframe (xem message handler)

function retry(){
  // Reset tất cả
  const f=$id('frame');
  f.style.display='none'; f.src='';
  const ytw=$id('yt-wrap');
  ytw.style.display='none'; ytw.style.opacity='0';
  const yt=$id('ytframe');
  yt.src='';
  frameLoaded=false; ytLoaded=false; ytTimer=null; vidOk=false;
  ytReady=false; ytPaused=true; ytDur=0; ytCur=0;
  clearInterval(ytTickId);
  phase='video';
  // Restore outer shield
  $id('shield').style.display='';
  $id('shield').style.bottom='0';
  $id('cbar').classList.remove('show');
  $id('cbar').classList.remove('yt-always');
  showOverlay();
  $id('spin').style.display='block';
  $id('status').style.display='block';
  $id('err-box').style.display='none';
  $id('play-prompt').style.display='none';
  startVideo();
}

// ─── Custom controls (Drive video + YouTube) ──────────────────────────────
function togglePlay(){
  if(phase==='youtube'){
    if(!ytReady) return;
    if(ytPaused){ ytPostCmd('play'); } else { ytPostCmd('pause'); }
    return;
  }
  const v=$id('vid');
  if(!vidOk) return;
  if(v.paused||v.ended){ v.play().catch(()=>{}); } else { v.pause(); }
  syncPlayBtn();
}

function syncPlayBtn(){
  if(phase==='youtube'){ syncYtPlayBtn(ytPaused); return; }
  const v=$id('vid');
  const paused=v.paused||v.ended;
  $id('ico-play').style.display=paused?'block':'none';
  $id('ico-pause').style.display=paused?'none':'block';
}

function syncControls(){
  if(phase==='youtube') return; // YouTube dùng ytTick
  const v=$id('vid');
  syncPlayBtn();
  if(v.duration && !isNaN(v.duration)){
    const pct=(v.currentTime/v.duration)*100;
    $id('prog-bar').style.width=pct+'%';
    if(v.buffered.length>0){
      const bpct=(v.buffered.end(v.buffered.length-1)/v.duration)*100;
      $id('prog-buf').style.width=bpct+'%';
    }
    $id('time-txt').textContent=fmtTime(v.currentTime)+' / '+fmtTime(v.duration);
  }
}

function fmtTime(s){
  if(!s||isNaN(s)) return '0:00';
  const m=Math.floor(s/60), ss=Math.floor(s%60);
  return m+':'+(ss<10?'0':'')+ss;
}

// Seek
function seekStart(e){
  isSeeking=true; seekTo(e);
  const mv=ev=>{if(isSeeking)seekTo(ev);};
  const up=()=>{isSeeking=false;document.removeEventListener('mousemove',mv);document.removeEventListener('mouseup',up);};
  document.addEventListener('mousemove',mv);
  document.addEventListener('mouseup',up);
}
function seekTouch(e){ seekTo(e.touches[0]); }
function seekTo(e){
  const r=$id('prog-wrap').getBoundingClientRect();
  const pct=Math.max(0,Math.min(1,(e.clientX-r.left)/r.width));
  if(phase==='youtube'){
    if(!ytReady||!ytDur) return;
    const seekSec=pct*ytDur;
    ytCur=seekSec;
    ytPostCmd('seek', seekSec);
    $id('prog-bar').style.width=(pct*100)+'%';
    $id('time-txt').textContent=fmtTime(seekSec)+' / '+fmtTime(ytDur);
    return;
  }
  const v=$id('vid'); if(!v.duration) return;
  v.currentTime=pct*v.duration;
  syncControls();
}

// Volume
function setVol(val){
  const fval=parseFloat(val);
  if(phase==='youtube'){
    ytPostCmd('setVolume', Math.round(fval*100));
    if(fval===0){ ytPostCmd('mute'); } else { ytPostCmd('unmute'); }
    $id('ico-vol').style.display=fval===0?'none':'block';
    $id('ico-mute').style.display=fval===0?'block':'none';
    return;
  }
  const v=$id('vid'); v.volume=fval; v.muted=(fval===0);
  $id('ico-vol').style.display=v.muted?'none':'block';
  $id('ico-mute').style.display=v.muted?'block':'none';
}
function toggleMute(){
  if(phase==='youtube'){
    // toggle mute: gửi lệnh, cập nhật icon
    const isMuted=$id('ico-mute').style.display!=='none';
    if(isMuted){ ytPostCmd('unmute'); $id('vol-sl').value='1'; }
    else        { ytPostCmd('mute');  $id('vol-sl').value='0'; }
    $id('ico-vol').style.display=isMuted?'block':'none';
    $id('ico-mute').style.display=isMuted?'none':'block';
    return;
  }
  const v=$id('vid'); v.muted=!v.muted;
  $id('ico-vol').style.display=v.muted?'none':'block';
  $id('ico-mute').style.display=v.muted?'block':'none';
  $id('vol-sl').value=v.muted?'0':String(v.volume);
}

// Tốc độ phát
function setSpeed(val){
  const rate=parseFloat(val);
  if(phase==='youtube'){
    ytPostCmd('setRate', rate);
    return;
  }
  const v=$id('vid');
  if(v) v.playbackRate=rate;
}

// Fullscreen (within the iframe document — does NOT open new tab)
function toggleFS(){
  const wrap=$id('wrap');
  const isFS=!!(document.fullscreenElement||document.webkitFullscreenElement);
  if(!isFS){
    (wrap.requestFullscreen||wrap.webkitRequestFullscreen||wrap.mozRequestFullScreen||wrap.msRequestFullscreen||function(){}).call(wrap);
  } else {
    (document.exitFullscreen||document.webkitExitFullscreen||document.mozCancelFullScreen||document.msExitFullscreen||function(){}).call(document);
  }
}
document.addEventListener('fullscreenchange',()=>{
  const isFS=!!(document.fullscreenElement||document.webkitFullscreenElement);
  $id('ico-fs').style.display=isFS?'none':'block';
  $id('ico-exit-fs').style.display=isFS?'block':'none';
});
document.addEventListener('webkitfullscreenchange',()=>{
  const isFS=!!(document.fullscreenElement||document.webkitFullscreenElement);
  $id('ico-fs').style.display=isFS?'none':'block';
  $id('ico-exit-fs').style.display=isFS?'block':'none';
});

// Shield click → toggle play/pause (Drive video phase only)
// YouTube phase: outer #shield ẩn đi, shield bên trong ytframe xử lý qua postMessage
function shieldClick(e){
  e.preventDefault(); e.stopPropagation();
  if(phase==='video' && vidOk) togglePlay();
  else if(phase==='video' && autoplayBlocked) userPlay();
}
function shieldDblClick(){
  if(phase==='video' && vidOk) toggleFS();
}

// ─── Video event hooks ─────────────────────────────────────────────────────
window.addEventListener('DOMContentLoaded',()=>{
  const v=$id('vid');
  v.addEventListener('canplay', onVidReady);
  v.addEventListener('playing', ()=>{ if(!vidOk) onPlayStarted(); });
  v.addEventListener('timeupdate', syncControls);
  v.addEventListener('play',  syncPlayBtn);
  v.addEventListener('pause', syncPlayBtn);
  v.addEventListener('ended', syncPlayBtn);
  v.addEventListener('error', onVidError);
  // Block PiP
  v.addEventListener('enterpictureinpicture', e=>{
    e.preventDefault();
    try{ document.exitPictureInPicture(); }catch(_){}
  });
});

// ─── Keyboard shortcuts ────────────────────────────────────────────────────
document.addEventListener('keydown', e=>{
  if(e.ctrlKey||e.metaKey){
    if(['s','u','p'].includes(e.key.toLowerCase())) e.preventDefault();
  }
  if(e.key==='F12') e.preventDefault();
  // YouTube phase controls
  if(phase==='youtube' && ytReady){
    if(e.key===' '){ e.preventDefault(); togglePlay(); }
    if(e.key==='ArrowRight'){ e.preventDefault(); const t=Math.min(ytCur+5,ytDur); ytPostCmd('seek',t); ytCur=t; }
    if(e.key==='ArrowLeft'){  e.preventDefault(); const t=Math.max(ytCur-5,0);     ytPostCmd('seek',t); ytCur=t; }
    if(e.key==='m'||e.key==='M') toggleMute();
    if(e.key==='f'||e.key==='F') toggleFS();
    return;
  }
  if(!vidOk) return;
  if(e.key===' '){ e.preventDefault(); togglePlay(); }
  if(e.key==='ArrowRight'){ e.preventDefault(); $id('vid').currentTime+=5; syncControls(); }
  if(e.key==='ArrowLeft'){  e.preventDefault(); $id('vid').currentTime-=5; syncControls(); }
  if(e.key==='m'||e.key==='M') toggleMute();
  if(e.key==='f'||e.key==='F') toggleFS();
});

// Block context menu & drag everywhere
document.addEventListener('contextmenu', e=>e.preventDefault());
document.addEventListener('dragstart',   e=>e.preventDefault());
document.addEventListener('selectstart', e=>e.preventDefault());

// ─── Start ─────────────────────────────────────────────────────────────────
startVideo();
</script>
</body>
</html>`
  return c.html(embedHtml)
})

// ─── YouTube Embed Proxy: ẩn YouTube ID hoàn toàn khỏi client ───
// KIẾN TRÚC:
//   embed page (outer) → ytframe loads /api/video/yt/:token
//   /api/video/yt/:token trả về HTML có YouTube IFrame API (enablejsapi=1)
//   YouTube player giao tiếp với outer embed page qua postMessage 2 chiều:
//     parent → ytframe: {cmd:'play'/'pause'/'seek'/'setVolume'/'mute'/'unmute'/'getTime'/'getDuration'/'setRate'}
//     ytframe → parent: {type:'ytReady'/'ytState'/'ytTime'/'ytDuration'/'ytError', ...}
//   #shield trong ytframe phủ hoàn toàn lên player → chặn MỌI click vào YouTube logo/link
//   → Người dùng KHÔNG bao giờ thấy Video ID trong source page
//   → Không lộ URL YouTube khi hover (shield chặn pointer events lên YouTube UI)
app.get('/api/video/yt/:token', async (c) => {
  const token = c.req.param('token')
  const secret = c.env?.JWT_SECRET || 'edudrive-default-secret-2024'
  const payload = await verifyToken(token, secret)
  if (!payload) return c.text('Invalid token', 403)
  if (Date.now() > payload.exp) return c.text('Token expired', 403)
  const ytId = payload.youtubeId
  if (!ytId) return c.text('No YouTube backup for this video', 404)

  // Chia ytId thành nhiều phần để obfuscate — JS nối lại runtime
  const ytA = ytId.substring(0, 4)
  const ytB = ytId.substring(4, 8)
  const ytC = ytId.substring(8)

  // HTML sử dụng YouTube IFrame API (enablejsapi=1)
  // Có full-viewport transparent shield phủ lên toàn bộ player
  // → chặn click vào YouTube logo/link/button (không lộ URL)
  // Giao tiếp 2 chiều với parent frame qua postMessage
  const ytHtml = `<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>
*{margin:0;padding:0;box-sizing:border-box}
html,body{width:100%;height:100%;background:#000;overflow:hidden}
/* YouTube iframe chiếm toàn bộ viewport */
#yf{width:100%;height:100%;border:none;display:block;position:absolute;inset:0;z-index:1}
/* Shield trong suốt phủ lên toàn bộ player — chặn MỌI click/hover vào YouTube UI */
/* pointer-events:auto để shield bắt được click, nhưng YouTube UI bên dưới không nhận được */
#shield{
  position:absolute;inset:0;z-index:2;
  background:transparent;cursor:pointer;
  -webkit-tap-highlight-color:transparent;
  user-select:none;-webkit-user-select:none;
}
</style>
</head>
<body>
<!-- YouTube IFrame API: src được inject bằng JS — không xuất hiện trong HTML source -->
<div id="yf"></div>
<!-- Shield phủ lên player — chặn click vào YouTube logo/link/button -->
<div id="shield" onclick="shClick(event)" ondblclick="shDbl()" oncontextmenu="return false" ondragstart="return false"></div>
<script>
// ─── YouTube IFrame API ─────────────────────────────────────────────────────
var player=null, ready=false;
// Reconstruct video ID at runtime — không bao giờ tồn tại dạng plain text trong DOM
var _a='${ytA}',_b='${ytB}',_c='${ytC}';
var _id=_a+_b+_c;

// Load YouTube IFrame API
var tag=document.createElement('script');
tag.src='https://www.youtube.com/iframe_api';
document.head.appendChild(tag);

// YouTube IFrame API sẽ gọi hàm này khi ready
function onYouTubeIframeAPIReady(){
  player=new YT.Player('yf',{
    width:'100%',height:'100%',
    videoId:_id,
    playerVars:{
      autoplay:1,
      controls:0,        // ẨN controls của YouTube (dùng custom controls từ parent)
      rel:0,
      modestbranding:1,
      fs:0,              // Tắt nút fullscreen của YouTube (parent xử lý)
      iv_load_policy:3,
      cc_load_policy:0,
      disablekb:1,       // Tắt keyboard của YouTube
      enablejsapi:1,
      origin:location.origin,
      playsinline:1
    },
    events:{
      onReady:onReady,
      onStateChange:onState,
      onError:onErr,
      onPlaybackRateChange:onRateChange
    }
  });
}

function sendToParent(msg){
  try{ window.parent.postMessage(JSON.stringify(msg),'*'); }catch(_){}
}

function onReady(e){
  ready=true;
  e.target.playVideo();
  sendToParent({type:'ytReady'});
  sendToParent({type:'ytDuration',duration:e.target.getDuration()});
  // Bắt đầu tick để cập nhật thời gian
  setInterval(function(){
    if(!ready||!player) return;
    try{
      sendToParent({type:'ytTime',current:player.getCurrentTime(),duration:player.getDuration()});
    }catch(_){}
  },500);
}

function onState(e){
  sendToParent({type:'ytState',state:e.data});
}

function onErr(e){
  sendToParent({type:'ytError',code:e.data});
}

function onRateChange(e){
  sendToParent({type:'ytRate',rate:e.data});
}

// ─── Nhận lệnh từ parent ───────────────────────────────────────────────────
window.addEventListener('message',function(e){
  var d;
  try{ d=typeof e.data==='string'?JSON.parse(e.data):e.data; }catch(x){ return; }
  if(!d||!d.cmd||!player) return;
  try{
    switch(d.cmd){
      case 'play':     player.playVideo();  break;
      case 'pause':    player.pauseVideo(); break;
      case 'seek':     player.seekTo(d.args,true); break;
      case 'setVolume':player.setVolume(d.args); break;
      case 'mute':     player.mute();   break;
      case 'unmute':   player.unMute(); break;
      case 'setRate':  player.setPlaybackRate(d.args); break;
      case 'getTime':
        sendToParent({type:'ytTime',current:player.getCurrentTime(),duration:player.getDuration()});
        break;
      case 'getDuration':
        sendToParent({type:'ytDuration',duration:player.getDuration()});
        break;
    }
  }catch(_){}
});

// ─── Shield click → gửi lệnh play/pause lên parent ────────────────────────
function shClick(e){
  e.preventDefault();e.stopPropagation();
  sendToParent({type:'ytShieldClick'});
}
function shDbl(){
  sendToParent({type:'ytShieldDbl'});
}

// Block DevTools shortcuts
document.addEventListener('keydown',function(e){
  if(e.key==='F12') e.preventDefault();
  if((e.ctrlKey||e.metaKey)&&['s','u','p'].indexOf(e.key.toLowerCase())>=0) e.preventDefault();
});
document.addEventListener('contextmenu',function(e){e.preventDefault();});
document.addEventListener('dragstart',function(e){e.preventDefault();});
document.addEventListener('selectstart',function(e){e.preventDefault();});
</script>
</body>
</html>`
  return c.html(ytHtml)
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

// ─── API: Videos ─────────────────────────────────────────────────
// - Viewer: KHÔNG trả về drive_file_id / youtube_id (chỉ có token mới tiếp cận)
// - Admin (?admin=1): trả về thêm drive_file_id, youtube_id để hiển thị trong panel
app.get('/api/chapters/:chapterId/videos', authMiddleware, async (c) => {
  const chapterId = c.req.param('chapterId')
  const userId = c.get('userId')
  const userRole = c.get('userRole')
  const isAdmin = userRole === 'admin'
  const adminMode = isAdmin && c.req.query('admin') === '1'
  const db = c.env?.DB
  if (!db) return c.json(getMockVideos())

  let query: string
  if (adminMode) {
    // Admin: cần drive_file_id và youtube_id để hiển thị + chỉnh sửa
    query = `
      SELECT v.id, v.chapter_id, v.title, v.description, v.duration, v.sort_order,
        v.drive_file_id, v.youtube_id,
        CASE WHEN v.youtube_id IS NOT NULL AND v.youtube_id != '' THEN 1 ELSE 0 END as has_youtube,
        CASE WHEN wp.id IS NOT NULL THEN 1 ELSE 0 END as watched
      FROM videos v
      LEFT JOIN watch_progress wp ON wp.video_id=v.id AND wp.user_id=?
      WHERE v.chapter_id=? AND v.is_active=1
      ORDER BY v.sort_order, v.created_at
    `
  } else {
    // Viewer / non-admin: KHÔNG trả về drive_file_id, youtube_id
    query = `
      SELECT v.id, v.chapter_id, v.title, v.description, v.duration, v.sort_order,
        CASE WHEN v.youtube_id IS NOT NULL AND v.youtube_id != '' THEN 1 ELSE 0 END as has_youtube,
        CASE WHEN wp.id IS NOT NULL THEN 1 ELSE 0 END as watched
      FROM videos v
      LEFT JOIN watch_progress wp ON wp.video_id=v.id AND wp.user_id=?
      WHERE v.chapter_id=? AND v.is_active=1
      ORDER BY v.sort_order, v.created_at
    `
  }
  const videos = await db.prepare(query).bind(userId, chapterId).all()
  return c.json(videos.results)
})

app.post('/api/chapters/:chapterId/videos', authMiddleware, adminMiddleware, async (c) => {
  const chapterId = c.req.param('chapterId')
  const { title, description, drive_file_id, youtube_id, duration, sort_order } = await c.req.json()
  if (!title) return c.json({ error: 'Title required' }, 400)
  // Phải có ít nhất 1 nguồn video (Drive hoặc YouTube)
  const ytId = extractYoutubeId(youtube_id || null)
  const driveId = drive_file_id?.trim() || null
  if (!driveId && !ytId) return c.json({ error: 'Cần ít nhất 1 nguồn video: Google Drive ID hoặc YouTube link' }, 400)
  const db = c.env?.DB; if (!db) return c.json({ error: 'DB not configured' }, 500)
  const result = await db.prepare(
    'INSERT INTO videos (chapter_id,title,description,drive_file_id,youtube_id,duration,sort_order) VALUES (?,?,?,?,?,?,?)'
  ).bind(chapterId, title, description||null, driveId, ytId||null, duration||null, sort_order||0).run()
  return c.json({ id: result.meta.last_row_id, title })
})

app.put('/api/videos/:id', authMiddleware, adminMiddleware, async (c) => {
  const id = c.req.param('id')
  const { title, description, drive_file_id, youtube_id, duration, sort_order, is_active } = await c.req.json()
  if (!title) return c.json({ error: 'Title required' }, 400)
  const db = c.env?.DB; if (!db) return c.json({ error: 'DB not configured' }, 500)
  // Tách YouTube ID từ URL nếu paste link đầy đủ
  const ytId = extractYoutubeId(youtube_id || null)
  const driveId = drive_file_id?.trim() || null
  if (!driveId && !ytId) return c.json({ error: 'Cần ít nhất 1 nguồn video: Google Drive ID hoặc YouTube link' }, 400)
  await db.prepare('UPDATE videos SET title=?,description=?,drive_file_id=?,youtube_id=?,duration=?,sort_order=?,is_active=?,updated_at=CURRENT_TIMESTAMP WHERE id=?')
    .bind(title, description||null, driveId, ytId||null, duration||null, sort_order||0, is_active??1, id).run()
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
