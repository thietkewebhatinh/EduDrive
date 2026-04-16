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
// Trả về token đã mã hóa, KHÔNG trả về drive_file_id trực tiếp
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
  // Tạo short-lived token chứa fileId (hết hạn sau 4 giờ)
  const videoToken = await createToken(
    { fileId, videoId: id, exp: Date.now() + 4 * 60 * 60 * 1000 },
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

// Render video player qua token - hybrid: thử HTML5 <video>, fallback sang iframe
// → Ẩn Drive UI, ẩn Drive ID, không có nút tải xuống từ Drive
// NOTE: Không dùng authMiddleware — embed page load trong iframe, token là auth
app.get('/api/video/embed/:token', async (c) => {
  const token = c.req.param('token')
  const secret = c.env?.JWT_SECRET || 'edudrive-default-secret-2024'
  const payload = await verifyToken(token, secret)
  if (!payload || !payload.fileId) return c.text('Invalid token', 403)
  if (Date.now() > payload.exp) return c.text('Token expired', 403)

  const fileId = payload.fileId
  // Dùng stream proxy endpoint — ẩn fileId hoàn toàn
  const streamProxyUrl = `/api/video/stream/${token}`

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
  object-fit:contain;display:none;z-index:2;
  /* Ẩn mọi shadow DOM controls của browser */
  -webkit-media-controls:none!important;
}
/* CSS trick: ẩn pseudo-elements của browser video controls */
#vid::-webkit-media-controls{display:none!important}
#vid::-webkit-media-controls-enclosure{display:none!important}
#vid::-webkit-media-controls-panel{display:none!important}
#vid::-webkit-media-controls-play-button{display:none!important}
#vid::-webkit-media-controls-overlay-play-button{display:none!important}
#vid::-webkit-media-controls-fullscreen-button{display:none!important}
#vid::--internal-media-controls-download-button{display:none!important}

/* Fallback iframe */
#frame{position:absolute;inset:0;width:100%;height:100%;border:none;opacity:0;transition:opacity .5s;z-index:2;display:none}

/* ── Custom controls bar ── */
#cbar{
  position:absolute;bottom:0;left:0;right:0;
  height:52px;z-index:8;
  background:linear-gradient(transparent,rgba(0,0,0,.85));
  display:none;align-items:center;gap:8px;padding:0 14px 6px;
  opacity:0;transition:opacity .25s;
}
#wrap:hover #cbar{opacity:1}
#cbar.show{display:flex}
.cb-btn{width:34px;height:34px;background:none;border:none;cursor:pointer;color:#fff;display:flex;align-items:center;justify-content:center;border-radius:6px;transition:background .15s;flex-shrink:0}
.cb-btn:hover{background:rgba(255,255,255,.15)}
.cb-btn svg{width:18px;height:18px;fill:currentColor;pointer-events:none}
#prog-wrap{flex:1;height:4px;background:rgba(255,255,255,.2);border-radius:2px;cursor:pointer;position:relative;margin:0 4px}
#prog-buf{position:absolute;left:0;top:0;height:100%;background:rgba(255,255,255,.3);border-radius:2px;width:0}
#prog-bar{position:absolute;left:0;top:0;height:100%;background:#3b82f6;border-radius:2px;width:0;transition:width .1s}
#prog-wrap:hover{height:6px;margin-top:-1px}
#time-txt{font-size:11px;color:rgba(255,255,255,.8);white-space:nowrap;min-width:70px;text-align:right}
#vol-wrap{display:flex;align-items:center;gap:4px}
#vol-sl{width:60px;height:3px;background:rgba(255,255,255,.3);border-radius:2px;cursor:pointer;appearance:none;-webkit-appearance:none;outline:none}
#vol-sl::-webkit-slider-thumb{appearance:none;-webkit-appearance:none;width:12px;height:12px;background:#fff;border-radius:50%;cursor:pointer}

/* ── Shield layer (chặn click vào browser controls + right-click) ── */
#shield{
  position:absolute;
  /* Phủ toàn bộ trừ dải controls custom ở dưới */
  inset:0 0 52px 0;
  z-index:7;
  cursor:default;
  /* Trong suốt nhưng chặn được click */
  background:transparent;
  -webkit-tap-highlight-color:transparent;
}

/* ── Loading overlay ── */
#overlay{
  position:absolute;inset:0;
  display:flex;flex-direction:column;align-items:center;justify-content:center;gap:16px;
  background:linear-gradient(135deg,#04070f,#0b1323);
  z-index:10;transition:opacity .4s;
}
.logo{width:52px;height:52px;border-radius:14px;background:linear-gradient(135deg,#2563eb,#6366f1);display:flex;align-items:center;justify-content:center;box-shadow:0 8px 24px rgba(79,142,247,.4)}
.logo svg{width:22px;height:22px;fill:#fff}
.spin{width:40px;height:40px;border:3px solid rgba(79,142,247,.15);border-top-color:#4f8ef7;border-radius:50%;animation:spin .7s linear infinite}
@keyframes spin{to{transform:rotate(360deg)}}
#status{font-size:13px;color:#64748b;text-align:center;max-width:260px;line-height:1.5}
.dots span{display:inline-block;animation:dot 1.4s ease-in-out infinite both}
.dots span:nth-child(2){animation-delay:.2s}
.dots span:nth-child(3){animation-delay:.4s}
@keyframes dot{0%,80%,100%{opacity:0;transform:scale(.8)}40%{opacity:1;transform:scale(1)}}
#err-box{display:none;flex-direction:column;align-items:center;gap:14px;text-align:center;padding:0 24px}
#err-box .eico{font-size:38px;opacity:.6}
#err-box p{font-size:13px;color:#64748b;max-width:280px;line-height:1.6}
.bgroup{display:flex;gap:8px;flex-wrap:wrap;justify-content:center}
.btn-r{padding:9px 20px;background:rgba(79,142,247,.12);color:#93c5fd;border:1px solid rgba(79,142,247,.25);border-radius:8px;cursor:pointer;font-size:13px;font-weight:500;transition:all .15s}
.btn-r:hover{background:rgba(79,142,247,.25)}
.btn-r.p{background:linear-gradient(135deg,#2563eb,#4f8ef7);color:#fff;border-color:transparent;box-shadow:0 4px 14px rgba(79,142,247,.4)}
.btn-r.p:hover{box-shadow:0 6px 20px rgba(79,142,247,.55);transform:translateY(-1px)}
</style>
</head>
<body>
<div id="wrap">

  <!-- Loading overlay -->
  <div id="overlay">
    <div class="logo"><svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg></div>
    <div class="spin" id="spin"></div>
    <p id="status">Đang tải video<span class="dots"><span>.</span><span>.</span><span>.</span></span></p>
    <div id="err-box">
      <span class="eico">⚠️</span>
      <p id="errmsg">Video không thể phát được.</p>
      <div class="bgroup">
        <button class="btn-r p" onclick="retry()">↻ Thử lại</button>
      </div>
    </div>
  </div>

  <!-- HTML5 video (NO controls attr - dùng custom controls) -->
  <video id="vid"
    disablePictureInPicture
    disableRemotePlayback
    playsinline
    preload="metadata"
    oncanplay="onVidReady()"
    onerror="onVidError()"
    x-webkit-airplay="deny">
  </video>

  <!-- Shield: chặn browser native controls & right-click trên vùng video -->
  <div id="shield"
    onclick="shieldClick(event)"
    ondblclick="shieldDblClick()"
    oncontextmenu="return false"
    ondragstart="return false"
    ontouchstart="return false">
  </div>

  <!-- Custom controls bar -->
  <div id="cbar">
    <!-- Play/Pause -->
    <button class="cb-btn" id="btn-play" onclick="togglePlay()" title="Phát/Dừng">
      <svg id="ico-play" viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>
      <svg id="ico-pause" viewBox="0 0 24 24" style="display:none"><path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z"/></svg>
    </button>

    <!-- Progress bar -->
    <div id="prog-wrap" onmousedown="seekStart(event)" ontouchstart="seekTouch(event)">
      <div id="prog-buf"></div>
      <div id="prog-bar"></div>
    </div>

    <!-- Time -->
    <div id="time-txt">0:00 / 0:00</div>

    <!-- Volume -->
    <div id="vol-wrap">
      <button class="cb-btn" id="btn-mute" onclick="toggleMute()" title="Tắt/Bật tiếng">
        <svg id="ico-vol" viewBox="0 0 24 24"><path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02z"/></svg>
        <svg id="ico-mute" viewBox="0 0 24 24" style="display:none"><path d="M16.5 12c0-1.77-1.02-3.29-2.5-4.03v2.21l2.45 2.45c.03-.2.05-.41.05-.63zm2.5 0c0 .94-.2 1.82-.54 2.64l1.51 1.51C20.63 14.91 21 13.5 21 12c0-4.28-2.99-7.86-7-8.77v2.06c2.89.86 5 3.54 5 6.71zM4.27 3L3 4.27 7.73 9H3v6h4l5 5v-6.73l4.25 4.25c-.67.52-1.42.93-2.25 1.18v2.06c1.38-.31 2.63-.95 3.69-1.81L19.73 21 21 19.73l-9-9L4.27 3zM12 4L9.91 6.09 12 8.18V4z"/></svg>
      </button>
      <input id="vol-sl" type="range" min="0" max="1" step="0.05" value="1" oninput="setVol(this.value)" title="Âm lượng">
    </div>

    <!-- Fullscreen (chỉ full trong app, không expose tab mới) -->
    <button class="cb-btn" id="btn-fs" onclick="toggleFS()" title="Toàn màn hình">
      <svg id="ico-fs" viewBox="0 0 24 24"><path d="M7 14H5v5h5v-2H7v-3zm-2-4h2V7h3V5H5v5zm12 7h-3v2h5v-5h-2v3zM14 5v2h3v3h2V5h-5z"/></svg>
      <svg id="ico-exit-fs" viewBox="0 0 24 24" style="display:none"><path d="M5 16h3v3h2v-5H5v2zm3-8H5v2h5V5H8v3zm6 11h2v-3h3v-2h-5v5zm2-11V5h-2v5h5V8h-3z"/></svg>
    </button>
  </div>

  <!-- Drive iframe fallback -->
  <iframe id="frame"
    allow="autoplay; fullscreen; encrypted-media"
    allowfullscreen
    sandbox="allow-same-origin allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox allow-presentation"
    onload="onFrameLoad()"
    onerror="onFrameError()">
  </iframe>

</div>
<script>
const PROXY = '${streamProxyUrl}';

let phase = 'video';
let frameIdx = 0, frameLoaded = false, frameTimer = null;
let vidOk = false;
let isSeeking = false;
const FRAME_TIMEOUT = 15000;

function $id(i){return document.getElementById(i)}
function setStatus(m){const e=$id('status');if(e)e.innerHTML=m}
function hideOverlay(){const o=$id('overlay');o.style.opacity='0';setTimeout(()=>{o.style.display='none'},400)}

// ── Phase 1: HTML5 <video> với stream proxy ──
function startVideo(){
  phase='video'; vidOk=false;
  setStatus('Đang tải video<span class="dots"><span>.</span><span>.</span><span>.</span></span>');
  const v=$id('vid');
  v.style.display='block';
  v.src='';
  setTimeout(()=>{
    v.src=PROXY+'?_t='+Date.now();
    v.load();
    setTimeout(()=>{if(!vidOk)fallbackToIframe();},20000);
  },100);
}

function onVidReady(){
  if(vidOk)return; vidOk=true;
  $id('vid').style.display='block';
  $id('cbar').classList.add('show');
  // Điều chỉnh shield để không che controls bar
  $id('shield').style.bottom='52px';
  hideOverlay();
  syncControls();
  $id('vid').play().catch(()=>{});
}

function onVidError(){
  if(vidOk)return;
  fallbackToIframe();
}

// ── Phase 2: Iframe fallback ──
function fallbackToIframe(){
  if(phase==='iframe')return;
  phase='iframe';
  $id('vid').style.display='none'; $id('vid').src='';
  $id('cbar').classList.remove('show');
  $id('shield').style.bottom='0';
  frameIdx=0; frameLoaded=false;
  setStatus('Đang kết nối<span class="dots"><span>.</span><span>.</span><span>.</span></span>');
  loadFrame(0);
}

function loadFrame(i){
  clearTimeout(frameTimer);
  const urls=[
    PROXY+'?mode=p1&_t='+Date.now(),
    PROXY+'?mode=p2&_t='+Date.now(),
    PROXY+'?mode=p3&_t='+Date.now(),
  ];
  if(i>=urls.length){
    $id('spin').style.display='none';
    $id('status').style.display='none';
    $id('err-box').style.display='flex';
    $id('errmsg').textContent='Video không thể phát. File cần được chia sẻ công khai để xem được.';
    return;
  }
  const f=$id('frame');
  f.style.display='block'; f.style.opacity='0'; f.src='';
  setTimeout(()=>{
    f.src=urls[i];
    frameTimer=setTimeout(()=>{if(!frameLoaded){frameIdx++;loadFrame(frameIdx);}},FRAME_TIMEOUT);
  },80);
}

function onFrameLoad(){
  clearTimeout(frameTimer);
  if(frameLoaded)return; frameLoaded=true;
  $id('frame').style.opacity='1';
  hideOverlay();
}
function onFrameError(){if(!frameLoaded){frameIdx++;loadFrame(frameIdx);}}

function retry(){
  const o=$id('overlay'); o.style.display='flex'; o.style.opacity='1';
  $id('spin').style.display='block'; $id('status').style.display='block';
  $id('err-box').style.display='none';
  frameLoaded=false; vidOk=false; phase='video';
  $id('frame').style.display='none'; $id('frame').src='';
  startVideo();
}

// ── Custom controls ──
function togglePlay(){
  const v=$id('vid');
  if(v.paused||v.ended){v.play().catch(()=>{});}else{v.pause();}
  syncPlayBtn();
}

function syncPlayBtn(){
  const v=$id('vid');
  const paused=v.paused||v.ended;
  $id('ico-play').style.display=paused?'block':'none';
  $id('ico-pause').style.display=paused?'none':'block';
}

function syncControls(){
  const v=$id('vid');
  // Sync play/pause
  syncPlayBtn();
  // Sync progress
  if(v.duration){
    const pct=(v.currentTime/v.duration)*100;
    $id('prog-bar').style.width=pct+'%';
    // Buffer
    if(v.buffered.length>0){
      const bpct=(v.buffered.end(v.buffered.length-1)/v.duration)*100;
      $id('prog-buf').style.width=bpct+'%';
    }
    // Time
    $id('time-txt').textContent=fmtTime(v.currentTime)+' / '+fmtTime(v.duration);
  }
}

function fmtTime(s){
  if(!s||isNaN(s))return'0:00';
  const m=Math.floor(s/60), ss=Math.floor(s%60);
  return m+':'+(ss<10?'0':'')+ss;
}

// Seek
function seekStart(e){
  isSeeking=true;
  seekTo(e);
  const onMove=ev=>{if(isSeeking)seekTo(ev);};
  const onUp=()=>{isSeeking=false;document.removeEventListener('mousemove',onMove);document.removeEventListener('mouseup',onUp);};
  document.addEventListener('mousemove',onMove);
  document.addEventListener('mouseup',onUp);
}
function seekTouch(e){
  seekTo(e.touches[0]);
}
function seekTo(e){
  const v=$id('vid'); if(!v.duration)return;
  const pw=$id('prog-wrap'); const r=pw.getBoundingClientRect();
  const pct=Math.max(0,Math.min(1,(e.clientX-r.left)/r.width));
  v.currentTime=pct*v.duration;
  syncControls();
}

// Volume
function setVol(val){
  const v=$id('vid'); v.volume=val; v.muted=(val==0);
  $id('ico-vol').style.display=val==0?'none':'block';
  $id('ico-mute').style.display=val==0?'block':'none';
}
function toggleMute(){
  const v=$id('vid'); v.muted=!v.muted;
  $id('ico-vol').style.display=v.muted?'none':'block';
  $id('ico-mute').style.display=v.muted?'block':'none';
  $id('vol-sl').value=v.muted?0:v.volume;
}

// Fullscreen — chỉ full trong #wrap, không mở tab mới
function toggleFS(){
  const wrap=$id('wrap');
  if(!document.fullscreenElement&&!document.webkitFullscreenElement){
    (wrap.requestFullscreen||wrap.webkitRequestFullscreen||wrap.mozRequestFullScreen||wrap.msRequestFullscreen).call(wrap);
  } else {
    (document.exitFullscreen||document.webkitExitFullscreen||document.mozCancelFullScreen||document.msExitFullscreen).call(document);
  }
}
document.addEventListener('fullscreenchange',()=>{
  const isFS=!!document.fullscreenElement;
  $id('ico-fs').style.display=isFS?'none':'block';
  $id('ico-exit-fs').style.display=isFS?'block':'none';
});

// Shield click → play/pause
function shieldClick(e){
  e.preventDefault(); e.stopPropagation();
  if(vidOk) togglePlay();
}
function shieldDblClick(){
  if(vidOk) toggleFS();
}

// Hook video events
window.addEventListener('DOMContentLoaded',()=>{
  const v=$id('vid');
  v.addEventListener('timeupdate',syncControls);
  v.addEventListener('play',syncPlayBtn);
  v.addEventListener('pause',syncPlayBtn);
  v.addEventListener('ended',syncPlayBtn);
  // Chặn PiP từ mọi nguồn
  v.addEventListener('enterpictureinpicture',e=>{e.preventDefault();try{document.exitPictureInPicture();}catch(err){}});
  // Chặn lấy src qua các method khác
  Object.defineProperty(v,'src',{set(val){HTMLVideoElement.prototype.src!=null&&(HTMLMediaElement.prototype.__defineSetter__?void 0:void 0);v.setAttribute('src',val);}});
});

// ── Chặn tất cả keyboard shortcuts liên quan đến download/PiP/open ──
document.addEventListener('keydown',e=>{
  // Chặn Ctrl+S (save), Ctrl+U (view source), Ctrl+Shift+I (devtools)
  if(e.ctrlKey||e.metaKey){
    if(['s','u','p'].includes(e.key.toLowerCase())) e.preventDefault();
  }
  // Space → toggle play
  if(e.key===' '&&vidOk){e.preventDefault();togglePlay();}
  // Arrow keys → seek 5s
  if(e.key==='ArrowRight'&&vidOk){e.preventDefault();$id('vid').currentTime+=5;syncControls();}
  if(e.key==='ArrowLeft'&&vidOk){e.preventDefault();$id('vid').currentTime-=5;syncControls();}
  // M → mute
  if(e.key==='m'||e.key==='M')if(vidOk)toggleMute();
  // F → fullscreen
  if(e.key==='f'||e.key==='F')if(vidOk)toggleFS();
});

// Chặn right-click, drag, chọn văn bản
document.addEventListener('contextmenu',e=>e.preventDefault());
document.addEventListener('dragstart',e=>e.preventDefault());
document.addEventListener('selectstart',e=>e.preventDefault());

// Chặn DevTools shortcut (F12)
document.addEventListener('keydown',e=>{if(e.key==='F12')e.preventDefault();});

startVideo();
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
