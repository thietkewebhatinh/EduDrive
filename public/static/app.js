// ═══════════════════════════════════════════════════
//  EduDrive — Frontend SPA
//  Security: Drive IDs never exposed to frontend
//  Video: Token-based iframe embed (bypass 100MB)
//  v3.0 — Light/Dark theme toggle
// ═══════════════════════════════════════════════════

// ─── Theme ─────────────────────────────────────────
;(function initTheme() {
  const saved = localStorage.getItem('edu_theme') || 'dark'
  document.documentElement.setAttribute('data-theme', saved)
})()

function getTheme() { return document.documentElement.getAttribute('data-theme') || 'dark' }

function toggleTheme() {
  const next = getTheme() === 'dark' ? 'light' : 'dark'
  document.documentElement.setAttribute('data-theme', next)
  localStorage.setItem('edu_theme', next)
  // Update all toggle buttons in DOM
  document.querySelectorAll('.theme-toggle-knob').forEach(k => {
    k.innerHTML = next === 'light' ? '🌙' : '☀️'
  })
  document.querySelectorAll('.theme-toggle-label').forEach(l => {
    l.textContent = next === 'light' ? 'Sáng' : 'Tối'
  })
}

function buildThemeToggle() {
  const isDark = getTheme() === 'dark'
  return `
  <button class="theme-toggle" onclick="toggleTheme()" title="Chuyển chế độ sáng/tối" aria-label="Toggle theme">
    <div class="theme-toggle-knob">${isDark ? '☀️' : '🌙'}</div>
  </button>
  <span class="theme-toggle-label">${isDark ? 'Tối' : 'Sáng'}</span>`
}

const API = axios.create({ baseURL: '/', withCredentials: true })

// Disable default error for 401 (handled by interceptor)
API.interceptors.response.use(
  r => r,
  err => {
    if (err.response?.status === 401 && window.location.pathname !== '/login') {
      clearToken(); S.user = null; go('/login')
    }
    return Promise.reject(err)
  }
)

// ─── State ────────────────────────────────────────
const S = {
  user: null,
  courses: [],
  currentCourse: null,
  chapters: [],
  currentChapter: null,
  videos: [],
  currentVideo: null,
}

// ─── Auth helpers ──────────────────────────────────
function getToken() { return localStorage.getItem('edu_token') }
function setToken(t) { localStorage.setItem('edu_token', t) }
function clearToken() { localStorage.removeItem('edu_token') }
function authH() { const t = getToken(); return t ? { Authorization: `Bearer ${t}` } : {} }

async function apiFetch(method, url, data) {
  const res = await API({ method, url, data, headers: authH() })
  return res.data
}
const apiGet  = url      => apiFetch('get', url)
const apiPost = (url, d) => apiFetch('post', url, d)
const apiPut  = (url, d) => apiFetch('put', url, d)
const apiDel  = url      => apiFetch('delete', url)

// ─── Router ────────────────────────────────────────
function path() { return window.location.pathname }

function go(p) {
  window.history.pushState({}, '', p)
  render()
}

window.addEventListener('popstate', render)

// ─── Init ──────────────────────────────────────────
async function init() {
  try {
    if (getToken()) {
      S.user = await apiGet('/api/auth/me')
    }
  } catch { clearToken() }
  render()
}

function render() {
  const p = path()
  if (!S.user && p !== '/login') { renderLogin(); return }
  if (p === '/login') { renderLogin(); return }
  if (p.startsWith('/watch')) { renderWatch(); return }
  if (p.startsWith('/admin')) { renderAdmin(); return }
  renderHome()
}

// ═══════════════════════════════════════════════════
//  LOGIN
// ═══════════════════════════════════════════════════
function renderLogin() {
  document.getElementById('app').innerHTML = `
  <div class="login-page">
    <div class="login-bg">
      <div class="orb orb-1"></div>
      <div class="orb orb-2"></div>
      <div class="orb orb-3"></div>
    </div>
    <div class="login-card">
      <div class="login-logo">
        <div class="login-logo-icon">
          <i class="fas fa-graduation-cap"></i>
        </div>
        <h1>EduDrive</h1>
        <p>Nền tảng học tập trực tuyến</p>
      </div>

      <div id="login-alert" class="alert alert-error hidden">
        <i class="fas fa-exclamation-circle"></i>
        <span id="login-alert-msg"></span>
      </div>

      <form id="login-form" autocomplete="on">
        <div class="form-group">
          <label class="form-label">Tên đăng nhập</label>
          <div class="input-wrap">
            <i class="fas fa-user input-icon"></i>
            <input id="inp-user" type="text" name="username" class="form-input"
              placeholder="Nhập tên đăng nhập" required autocomplete="username">
          </div>
        </div>
        <div class="form-group">
          <label class="form-label">Mật khẩu</label>
          <div class="input-wrap">
            <i class="fas fa-lock input-icon"></i>
            <input id="inp-pass" type="password" name="password" class="form-input"
              placeholder="••••••••" required autocomplete="current-password">
            <button type="button" class="input-action" onclick="togglePwd()">
              <i class="fas fa-eye" id="pwd-eye"></i>
            </button>
          </div>
        </div>
        <button type="submit" class="login-submit" id="login-btn">
          <i class="fas fa-sign-in-alt"></i>&nbsp; Đăng nhập
        </button>
      </form>

      <p style="text-align:center;font-size:12px;color:var(--text-muted);margin-top:24px;">
        © 2024 EduDrive &nbsp;·&nbsp; Powered by Cloudflare
      </p>
    </div>
  </div>`

  document.getElementById('login-form').onsubmit = async e => {
    e.preventDefault()
    const btn = document.getElementById('login-btn')
    const alertEl = document.getElementById('login-alert')
    alertEl.classList.add('hidden')
    btn.disabled = true
    btn.innerHTML = '<span class="spinner"></span>&nbsp; Đang đăng nhập...'
    try {
      const data = await apiPost('/api/auth/login', {
        username: document.getElementById('inp-user').value.trim(),
        password: document.getElementById('inp-pass').value
      })
      setToken(data.token)
      S.user = data.user
      go('/')
    } catch (err) {
      const msg = err.response?.data?.error || 'Sai tên đăng nhập hoặc mật khẩu'
      document.getElementById('login-alert-msg').textContent = msg
      alertEl.classList.remove('hidden')
      btn.disabled = false
      btn.innerHTML = '<i class="fas fa-sign-in-alt"></i>&nbsp; Đăng nhập'
    }
  }
}

function togglePwd() {
  const i = document.getElementById('inp-pass')
  const eye = document.getElementById('pwd-eye')
  if (i.type === 'password') { i.type = 'text'; eye.className = 'fas fa-eye-slash' }
  else { i.type = 'password'; eye.className = 'fas fa-eye' }
}

async function logout() {
  await apiPost('/api/auth/logout', {}).catch(() => {})
  clearToken(); S.user = null; go('/login')
}

// ═══════════════════════════════════════════════════
//  HOME
// ═══════════════════════════════════════════════════
function renderHome() {
  document.getElementById('app').innerHTML = `
  <div class="sidebar-overlay" id="sidebar-overlay" onclick="closeSidebar()"></div>
  <div class="app-layout">
    ${buildSidebar()}
    <div class="main-wrap">
      ${buildTopbar()}
      <main class="main-content" id="main-content">
        ${buildWelcome()}
      </main>
    </div>
  </div>`
  loadCoursesNav()
}

function buildSidebar() {
  const u = S.user
  const isAdmin = u?.role === 'admin'
  return `
  <aside class="sidebar" id="sidebar">
    <div class="sidebar-logo">
      <div class="sidebar-logo-icon"><i class="fas fa-graduation-cap"></i></div>
      <div class="sidebar-logo-text">
        <div class="brand">EduDrive</div>
        <div class="tagline">Learning Platform</div>
      </div>
      <button class="icon-btn" style="margin-left:auto;display:none" id="sidebar-close-btn" onclick="closeSidebar()">
        <i class="fas fa-times"></i>
      </button>
    </div>

    <div class="sidebar-search">
      <div class="search-box">
        <i class="fas fa-search"></i>
        <input type="text" placeholder="Tìm khóa học..." id="search-inp" oninput="filterCourses(this.value)">
      </div>
    </div>

    <nav class="sidebar-nav" id="courses-nav">
      <div class="loading-screen" style="padding:30px 0">
        <div class="spinner"></div>
        <p>Đang tải...</p>
      </div>
    </nav>

    <div class="sidebar-footer">
      <div class="sidebar-theme-row">
        <i class="fas fa-circle-half-stroke" style="font-size:12px;color:var(--text-muted)"></i>
        <span style="font-size:12px;color:var(--text-muted);font-weight:500;flex:1">Giao diện</span>
        ${buildThemeToggle()}
      </div>
      <div class="user-card">
        <div class="user-avatar">${u?.username?.[0]?.toUpperCase() || 'U'}</div>
        <div class="user-info">
          <div class="user-name">${u?.username || ''}</div>
          <div class="user-role">${isAdmin ? '👑 Quản trị viên' : '👤 Học viên'}</div>
        </div>
        <div class="user-actions">
          ${isAdmin ? `<button class="icon-btn" title="Quản trị" onclick="go('/admin')"><i class="fas fa-cog"></i></button>` : ''}
          <button class="icon-btn danger" title="Đăng xuất" onclick="logout()"><i class="fas fa-sign-out-alt"></i></button>
        </div>
      </div>
    </div>
  </aside>`
}

function buildTopbar(breadcrumb = '') {
  const isAdmin = S.user?.role === 'admin'
  return `
  <header class="topbar">
    <button class="icon-btn topbar-hamburger" onclick="openSidebar()" style="display:flex">
      <i class="fas fa-bars"></i>
    </button>
    <div class="breadcrumb" id="breadcrumb">
      <i class="fas fa-house" style="color:var(--text-muted);font-size:11px;cursor:pointer" onclick="showWelcome()" title="Trang chủ"></i>
      <span class="sep">/</span>
      <span class="current">${breadcrumb || 'Trang chủ'}</span>
    </div>
    <div class="topbar-actions">
      <div class="theme-toggle-wrap">
        ${buildThemeToggle()}
      </div>
      ${isAdmin ? `
      <button class="btn btn-secondary btn-sm" onclick="go('/admin')" title="Quản trị">
        <i class="fas fa-sliders"></i>
        <span class="admin-btn-label"> Quản trị</span>
      </button>` : ''}
      <button class="icon-btn" onclick="logout()" title="Đăng xuất">
        <i class="fas fa-sign-out-alt"></i>
      </button>
    </div>
  </header>`
}

// ─── View mode state (grid | list | category) ─────────────────
let homeViewMode = localStorage.getItem('edu_view_mode') || 'grid'
let carouselIdx  = 0
let carouselTimer = null

function setViewMode(mode) {
  homeViewMode = mode
  localStorage.setItem('edu_view_mode', mode)
  document.querySelectorAll('.view-btn').forEach(b => b.classList.toggle('active', b.dataset.view === mode))
  renderHomeCoursesTable(currentFilteredCourses || allCourses)
}

let currentFilteredCourses = null

function buildWelcome() {
  const u = S.user
  const hour = new Date().getHours()
  const greeting = hour < 5 ? 'Chào buổi đêm' : hour < 12 ? 'Chào buổi sáng' : hour < 18 ? 'Chào buổi chiều' : 'Chào buổi tối'
  const greetEmoji = hour < 5 ? '🌙' : hour < 12 ? '☀️' : hour < 18 ? '🌤️' : '🌙'
  return `
  <div class="fade-in home-page-wrap">

    <!-- Hero greeting -->
    <div class="welcome-hero">
      <div class="welcome-hero-inner">
        <div class="welcome-hero-text">
          <div class="greeting-label">${greetEmoji} ${greeting}</div>
          <h2 class="greeting-title">Xin chào, <span class="text-gradient">${escHtml(u?.username||'')}</span>!</h2>
          <p class="greeting-sub">Khám phá khóa học, tiếp tục hành trình học tập của bạn.</p>
        </div>
        <div class="welcome-hero-stats">
          <div class="hero-stat">
            <div class="hero-stat-icon" style="background:rgba(79,142,247,.15);color:var(--primary)"><i class="fas fa-graduation-cap"></i></div>
            <div class="hero-stat-info">
              <div class="hero-stat-val" id="stat-courses">—</div>
              <div class="hero-stat-lbl">Khóa học</div>
            </div>
          </div>
          <div class="hero-stat-divider"></div>
          <div class="hero-stat">
            <div class="hero-stat-icon" style="background:rgba(34,211,238,.15);color:var(--accent-cyan)"><i class="fas fa-play-circle"></i></div>
            <div class="hero-stat-info">
              <div class="hero-stat-val" id="stat-videos">—</div>
              <div class="hero-stat-lbl">Bài học</div>
            </div>
          </div>
          <div class="hero-stat-divider"></div>
          <div class="hero-stat">
            <div class="hero-stat-icon" style="background:rgba(16,185,129,.15);color:var(--success)"><i class="fas fa-check-circle"></i></div>
            <div class="hero-stat-info">
              <div class="hero-stat-val" id="stat-watched">—</div>
              <div class="hero-stat-lbl">Đã xem</div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- Carousel spotlight -->
    <section class="carousel-section" id="carousel-section">
      <div class="carousel-track" id="carousel-track"></div>
      <button class="carousel-arrow carousel-prev" onclick="carouselMove(-1)" aria-label="Trước"><i class="fas fa-chevron-left"></i></button>
      <button class="carousel-arrow carousel-next" onclick="carouselMove(1)" aria-label="Tiếp"><i class="fas fa-chevron-right"></i></button>
      <div class="carousel-dots" id="carousel-dots"></div>
    </section>

    <!-- Toolbar: search + view switcher -->
    <div class="courses-toolbar">
      <div class="toolbar-left">
        <i class="fas fa-graduation-cap toolbar-icon"></i>
        <span class="toolbar-title">Tất cả khóa học</span>
        <span id="home-course-count" class="count-badge"></span>
      </div>
      <div class="toolbar-right">
        <div class="toolbar-search">
          <i class="fas fa-search toolbar-search-icon"></i>
          <input type="text" class="toolbar-search-inp" placeholder="Tìm khóa học..." id="home-search-inp"
            oninput="filterHomeCoursesTable(this.value)" autocomplete="off">
          <button class="toolbar-search-clear hidden" id="search-clear-btn" onclick="clearSearch()" title="Xóa"><i class="fas fa-times"></i></button>
        </div>
        <div class="view-switcher" role="group" aria-label="Chế độ xem">
          <button class="view-btn${homeViewMode==='grid'?' active':''}" data-view="grid"
            onclick="setViewMode('grid')" title="Dạng lưới">
            <i class="fas fa-th-large"></i><span class="view-btn-label">Lưới</span>
          </button>
          <button class="view-btn${homeViewMode==='list'?' active':''}" data-view="list"
            onclick="setViewMode('list')" title="Dạng danh sách">
            <i class="fas fa-list-ul"></i><span class="view-btn-label">Danh sách</span>
          </button>
          <button class="view-btn${homeViewMode==='category'?' active':''}" data-view="category"
            onclick="setViewMode('category')" title="Theo danh mục">
            <i class="fas fa-layer-group"></i><span class="view-btn-label">Danh mục</span>
          </button>
        </div>
      </div>
    </div>

    <!-- Course content area -->
    <div id="home-courses-table">
      <div class="courses-loading-placeholder">
        <div class="spinner"></div>
        <p>Đang tải khóa học...</p>
      </div>
    </div>

  </div>`
}

function clearSearch() {
  const inp = document.getElementById('home-search-inp')
  if (inp) { inp.value = ''; filterHomeCoursesTable('') }
  const btn = document.getElementById('search-clear-btn')
  if (btn) btn.classList.add('hidden')
}

function filterHomeCoursesTable(q) {
  currentFilteredCourses = q.trim()
    ? allCourses.filter(c => c.title.toLowerCase().includes(q.toLowerCase()) ||
        (c.description||'').toLowerCase().includes(q.toLowerCase()))
    : allCourses
  const btn = document.getElementById('search-clear-btn')
  if (btn) btn.classList.toggle('hidden', !q.trim())
  renderHomeCoursesTable(currentFilteredCourses)
}

// ── Shared helpers ─────────────────────────────────────────────
const CARD_COLORS = ['#6366f1','#8b5cf6','#ec4899','#f59e0b','#10b981','#06b6d4','#ef4444','#f97316']

function thumbStyle(c, i) {
  const col = CARD_COLORS[i % CARD_COLORS.length]
  return c.thumbnail_url
    ? `background:url('${escHtml(c.thumbnail_url)}') center/cover no-repeat;`
    : `background:linear-gradient(135deg,${col}33,${col}0d);`
}

function thumbPlaceholder(c) {
  return c.thumbnail_url ? '' : `<span class="thumb-emoji">🎓</span>`
}

function statsBadges(c, col) {
  return `
    <span class="course-stat-badge" style="color:${col}">
      <i class="fas fa-layer-group"></i>${c.chapter_count||0} chương
    </span>
    <span class="course-stat-badge" style="color:#34d399">
      <i class="fas fa-play-circle"></i>${c.video_count||0} bài
    </span>`
}

// ══════════════════════════════════════════════════════════════
//  CAROUSEL
// ══════════════════════════════════════════════════════════════
function buildCarousel(courses) {
  const track  = document.getElementById('carousel-track')
  const dots   = document.getElementById('carousel-dots')
  const section= document.getElementById('carousel-section')
  if (!track || !courses.length) return
  if (courses.length < 2) { if(section) section.style.display='none'; return }

  carouselIdx = 0
  const items = courses.slice(0, Math.min(5, courses.length)) // tối đa 5 slides

  const CAROUSEL_LABELS = ['🔥 Nổi bật', '⭐ Mới nhất', '🎯 Được yêu thích', '🚀 Trending', '💡 Đề xuất']

  track.innerHTML = items.map((c, i) => {
    const [cg1, cg2] = courseColor(c.id)
    const bg = c.thumbnail_url
      ? `background:url('${escHtml(c.thumbnail_url)}') center/cover no-repeat;`
      : `background:linear-gradient(135deg,${cg1},${cg2});`
    const label = CAROUSEL_LABELS[i % CAROUSEL_LABELS.length]
    return `
    <div class="carousel-slide" data-idx="${i}" onclick="selectCourseFromTable(${c.id})">
      <div class="carousel-slide-bg" style="${bg}"></div>
      <div class="carousel-slide-overlay"></div>
      <div class="carousel-slide-content">
        <div class="carousel-badge">${label}</div>
        <h3 class="carousel-title">${escHtml(c.title)}</h3>
        ${c.description ? `<p class="carousel-desc">${escHtml(c.description)}</p>` : ''}
        <div class="carousel-meta">
          <span class="carousel-meta-item"><i class="fas fa-layer-group"></i>${c.chapter_count||0} chương</span>
          <span class="carousel-meta-item"><i class="fas fa-play-circle"></i>${c.video_count||0} bài học</span>
        </div>
        <button class="carousel-cta" onclick="event.stopPropagation();selectCourseFromTable(${c.id})">
          <i class="fas fa-play"></i> Vào học ngay
        </button>
      </div>
      <div class="carousel-slide-idx">${i+1}/${items.length}</div>
    </div>`
  }).join('')

  // Dots
  if (dots) dots.innerHTML = items.map((_, i) =>
    `<button class="carousel-dot${i===0?' active':''}" onclick="carouselGoTo(${i})" aria-label="Slide ${i+1}"></button>`
  ).join('')

  carouselGoTo(0, false)
  startCarouselAuto(items.length)
}

function carouselGoTo(idx, animate = true) {
  const track  = document.getElementById('carousel-track')
  const dotEls = document.querySelectorAll('.carousel-dot')
  if (!track) return
  const slides = track.querySelectorAll('.carousel-slide')
  if (!slides.length) return
  carouselIdx = ((idx % slides.length) + slides.length) % slides.length
  slides.forEach((s, i) => {
    s.classList.toggle('active', i === carouselIdx)
    s.style.transition = animate ? 'opacity .5s ease, transform .5s ease' : 'none'
  })
  dotEls.forEach((d, i) => d.classList.toggle('active', i === carouselIdx))
}

function carouselMove(dir) {
  carouselGoTo(carouselIdx + dir)
  resetCarouselAuto()
}

function startCarouselAuto(len) {
  if (carouselTimer) clearInterval(carouselTimer)
  carouselTimer = setInterval(() => carouselGoTo(carouselIdx + 1), 4000)
}

function resetCarouselAuto() {
  const track = document.getElementById('carousel-track')
  if (!track) return
  const len = track.querySelectorAll('.carousel-slide').length
  startCarouselAuto(len)
}

// ══════════════════════════════════════════════════════════════
//  RENDER DISPATCHER
// ══════════════════════════════════════════════════════════════
function renderHomeCoursesTable(courses) {
  const el = document.getElementById('home-courses-table')
  if (!el) return
  currentFilteredCourses = courses

  const countEl = document.getElementById('home-course-count')
  if (countEl) countEl.textContent = `${courses.length} khóa học`

  if (!courses.length) {
    el.innerHTML = `<div class="empty-state" style="padding:48px 0">
      <span class="empty-icon">📚</span>
      <p style="font-size:13px;color:var(--text-muted)">Không tìm thấy khóa học nào</p>
    </div>`
    return
  }

  if (homeViewMode === 'grid')     el.innerHTML = buildGridView(courses)
  else if (homeViewMode === 'list') el.innerHTML = buildListView(courses)
  else                              el.innerHTML = buildCategoryView(courses)
}

// ══════════════════════════════════════════════════════════════
//  GRID VIEW
// ══════════════════════════════════════════════════════════════
function buildGridView(courses) {
  return `<div class="courses-grid">
    ${courses.map((c, i) => {
      const col = CARD_COLORS[i % CARD_COLORS.length]
      const hasBg = !!c.thumbnail_url
      return `
      <article class="grid-card" onclick="selectCourseFromTable(${c.id})" tabindex="0"
        onkeydown="if(event.key==='Enter')selectCourseFromTable(${c.id})">
        <div class="grid-card-thumb" style="${thumbStyle(c,i)}">
          ${hasBg ? '' : `<span class="grid-thumb-icon" style="color:${col}">🎓</span>`}
          <div class="grid-card-overlay"></div>
          <div class="grid-card-num" style="background:${col}">${i+1}</div>
          <div class="grid-card-play-overlay">
            <div class="grid-play-circle" style="background:${col}dd"><i class="fas fa-play"></i></div>
          </div>
        </div>
        <div class="grid-card-body">
          <h4 class="grid-card-title">${escHtml(c.title)}</h4>
          ${c.description ? `<p class="grid-card-desc">${escHtml(c.description)}</p>` : ''}
          <div class="grid-card-stats">
            <span class="grid-stat-chip" style="--chip-col:${col}">
              <i class="fas fa-layer-group"></i>${c.chapter_count||0} chương
            </span>
            <span class="grid-stat-chip grid-stat-chip--green">
              <i class="fas fa-film"></i>${c.video_count||0} bài
            </span>
          </div>
        </div>
        <div class="grid-card-footer">
          <button class="grid-card-btn" style="--btn-col:${col}"
            onclick="event.stopPropagation();selectCourseFromTable(${c.id})">
            <i class="fas fa-play-circle"></i>Vào học ngay
          </button>
        </div>
      </article>`
    }).join('')}
  </div>`
}

// ══════════════════════════════════════════════════════════════
//  LIST VIEW
// ══════════════════════════════════════════════════════════════
function buildListView(courses) {
  return `<div class="courses-list-view">
    ${courses.map((c, i) => {
      const col = CARD_COLORS[i % CARD_COLORS.length]
      return `
      <article class="list-card" onclick="selectCourseFromTable(${c.id})" tabindex="0"
        onkeydown="if(event.key==='Enter')selectCourseFromTable(${c.id})">
        <div class="list-card-thumb" style="${thumbStyle(c,i)}">
          ${c.thumbnail_url ? '' : `<span style="font-size:22px;opacity:.6">🎓</span>`}
          <div class="list-card-thumb-num" style="background:${col}">${i+1}</div>
        </div>
        <div class="list-card-body">
          <h4 class="list-card-title">${escHtml(c.title)}</h4>
          ${c.description ? `<p class="list-card-desc">${escHtml(c.description)}</p>` : ''}
          <div class="list-card-stats">
            <span class="list-stat-chip" style="color:${col}">
              <i class="fas fa-layer-group"></i>${c.chapter_count||0} chương
            </span>
            <span class="list-stat-chip" style="color:#34d399">
              <i class="fas fa-film"></i>${c.video_count||0} bài học
            </span>
          </div>
        </div>
        <div class="list-card-action">
          <button class="list-card-btn" style="--lbtn-col:${col}"
            onclick="event.stopPropagation();selectCourseFromTable(${c.id})">
            <i class="fas fa-play-circle"></i><span>Vào học</span>
          </button>
        </div>
      </article>`
    }).join('')}
  </div>`
}

// ══════════════════════════════════════════════════════════════
//  CATEGORY VIEW
// ══════════════════════════════════════════════════════════════
// Phân loại tự động dựa vào từ khóa trong tên/mô tả khóa học
const CATEGORIES = [
  { key: 'tech',      label: 'Công nghệ',       icon: 'fa-laptop-code',    keywords: ['javascript','python','react','next','node','web','code','lập trình','công nghệ','html','css','java','php','sql','database','api','backend','frontend','devops','cloud','ai','machine','deep learning'] },
  { key: 'design',    label: 'Thiết kế',         icon: 'fa-palette',        keywords: ['design','thiết kế','ui','ux','figma','photoshop','illustrator','canva','graphic','3d','motion','video','animation'] },
  { key: 'business',  label: 'Kinh doanh',       icon: 'fa-briefcase',      keywords: ['marketing','kinh doanh','business','seo','quảng cáo','ads','bán hàng','sale','tài chính','finance','kế toán','accounting','quản lý','management'] },
  { key: 'language',  label: 'Ngoại ngữ',        icon: 'fa-language',       keywords: ['english','tiếng anh','nhật','hàn','trung','ngoại ngữ','toeic','ielts','speaking','grammar','vocabulary'] },
  { key: 'soft',      label: 'Kỹ năng mềm',      icon: 'fa-users',          keywords: ['kỹ năng','soft skill','giao tiếp','thuyết trình','lãnh đạo','tư duy','mindset','productivity','thời gian'] },
  { key: 'other',     label: 'Khác',             icon: 'fa-star',           keywords: [] },
]

function categorizeCourse(c) {
  const text = (c.title + ' ' + (c.description||'')).toLowerCase()
  for (const cat of CATEGORIES) {
    if (cat.key === 'other') continue
    if (cat.keywords.some(k => text.includes(k))) return cat.key
  }
  return 'other'
}

function buildCategoryView(courses) {
  // Group by category
  const groups = {}
  CATEGORIES.forEach(cat => { groups[cat.key] = [] })
  courses.forEach((c, idx) => {
    const key = categorizeCourse(c)
    groups[key].push({ ...c, _idx: idx })
  })

  const usedCats = CATEGORIES.filter(cat => groups[cat.key].length > 0)
  const CAT_COLORS = { tech:'#6366f1', design:'#ec4899', business:'#f59e0b', language:'#06b6d4', soft:'#10b981', other:'#8b5cf6' }

  return `<div class="category-view">
    ${usedCats.map(cat => {
      const list = groups[cat.key]
      const catCol = CAT_COLORS[cat.key] || '#6366f1'
      return `
      <div class="category-group">
        <div class="category-header" style="--cat-col:${catCol}">
          <div class="category-icon-wrap">
            <div class="category-icon"><i class="fas ${cat.icon}"></i></div>
          </div>
          <div class="category-header-info">
            <h4 class="category-name">${cat.label}</h4>
            <span class="category-count">${list.length} khóa học</span>
          </div>
          <div class="category-header-line" style="background:${catCol}"></div>
        </div>
        <div class="category-cards-grid">
          ${list.map((c) => {
            const col = CARD_COLORS[c._idx % CARD_COLORS.length]
            return `
            <article class="cat-card" onclick="selectCourseFromTable(${c.id})" tabindex="0"
              onkeydown="if(event.key==='Enter')selectCourseFromTable(${c.id})">
              <div class="cat-card-thumb" style="${thumbStyle(c, c._idx)}">
                ${c.thumbnail_url ? '' : `<span style="font-size:18px;opacity:.6">🎓</span>`}
              </div>
              <div class="cat-card-body">
                <h5 class="cat-card-title">${escHtml(c.title)}</h5>
                ${c.description ? `<p class="cat-card-desc">${escHtml(c.description)}</p>` : ''}
                <div class="cat-card-stats">
                  <span class="cat-stat-chip" style="color:${col}"><i class="fas fa-layer-group"></i>${c.chapter_count||0} chương</span>
                  <span class="cat-stat-chip" style="color:#34d399"><i class="fas fa-film"></i>${c.video_count||0} bài</span>
                </div>
              </div>
              <div class="cat-card-arrow" style="color:${col}">
                <i class="fas fa-chevron-right"></i>
              </div>
            </article>`
          }).join('')}
        </div>
      </div>`
    }).join('')}
  </div>`
}

async function selectCourseFromTable(courseId) {
  // Đảm bảo S.courses đã có dữ liệu (đồng bộ với allCourses)
  if (!S.courses || !S.courses.length) S.courses = allCourses

  // Reset chapter state for fresh selection
  S.currentChapter = null

  // Tìm course item trong sidebar (data-id là string nên ép kiểu)
  const sidebarItem = document.querySelector(`.course-item[data-id="${courseId}"]`)
  if (sidebarItem) {
    // Sidebar đã render — dùng luồng bình thường
    selectCourse(courseId, sidebarItem)
    return
  }

  // Sidebar chưa render item này — select trực tiếp
  S.currentCourse = allCourses.find(c => c.id == courseId) // dùng == để match string/number
  if (!S.currentCourse) return

  // Show loading state immediately
  _renderCourseWithChapters(S.currentCourse, [])
  _updateCourseBreadcrumb(S.currentCourse)
  // Show spinner in chapters area
  const ca = document.getElementById('co-chapters-area')
  if (ca) ca.innerHTML = `<div class="loading-screen" style="padding:36px 0"><div class="spinner"></div><p style="font-size:13px;margin-top:8px;color:var(--text-muted)">Đang tải nội dung...</p></div>`

  try {
    S.chapters = await apiGet(`/api/courses/${courseId}/chapters`)
    // Update sidebar if element exists
    const chsEl = document.getElementById(`chs-${courseId}`)
    if (chsEl) renderChaptersInNav(chsEl, S.chapters)
    // Re-render overview with chapters
    _renderCourseWithChapters(S.currentCourse, S.chapters)
    // Auto-load first chapter
    if (S.chapters.length > 0) {
      _autoSelectChapter(S.chapters[0])
    }
  } catch (err) {
    console.warn('selectCourseFromTable chapters load error:', err)
    const ca2 = document.getElementById('co-chapters-area')
    if (ca2) ca2.innerHTML = `<div class="empty-state" style="padding:32px 0"><i class="fas fa-exclamation-triangle empty-icon" style="color:var(--danger)"></i><p style="font-size:13px">Lỗi tải dữ liệu khóa học</p></div>`
  }
}

let allCourses = []
async function loadCoursesNav() {
  try {
    S.courses = await apiGet('/api/courses')
    allCourses = S.courses
    currentFilteredCourses = allCourses
    renderCoursesNav(S.courses)
    buildCarousel(S.courses)
    renderHomeCoursesTable(S.courses)
    // Update stats
    const totalVideos = S.courses.reduce((a, c) => a + (c.video_count || 0), 0)
    const el = n => document.getElementById(n)
    if (el('stat-courses')) el('stat-courses').textContent = S.courses.length
    if (el('stat-videos')) el('stat-videos').textContent = totalVideos
    if (el('stat-watched')) el('stat-watched').textContent = '—'
  } catch (err) {
    const navEl = document.getElementById('courses-nav')
    if (navEl) navEl.innerHTML = `
      <div class="empty-state">
        <i class="fas fa-exclamation-triangle empty-icon"></i>
        <p style="font-size:12px">Lỗi tải dữ liệu</p>
      </div>`
    const tableEl = document.getElementById('home-courses-table')
    if (tableEl) tableEl.innerHTML = `
      <div class="empty-state" style="padding:40px 0">
        <i class="fas fa-exclamation-triangle empty-icon" style="color:var(--danger)"></i>
        <p style="font-size:13px">Lỗi tải danh sách khóa học</p>
      </div>`
  }
}

function renderCoursesNav(courses) {
  const nav = document.getElementById('courses-nav')
  if (!nav) return
  if (!courses.length) {
    nav.innerHTML = `<div class="empty-state" style="padding:30px 10px">
      <span class="empty-icon">📚</span>
      <p style="font-size:12px">Chưa có khóa học</p>
    </div>`
    return
  }
  const colors = ['#6366f1','#8b5cf6','#ec4899','#f59e0b','#10b981','#06b6d4','#ef4444','#f97316']
  nav.innerHTML = `
    <div class="nav-section-label">Khóa học (${courses.length})</div>
    ${courses.map((c, i) => {
      const col = colors[i % colors.length]
      return `
      <div class="course-item" data-id="${c.id}" onclick="selectCourse(${c.id},this)">
        <div class="course-item-header">
          <div class="course-num" style="background:${col}20;color:${col}">${i+1}</div>
          <div class="course-info">
            <div class="course-title">${c.title}</div>
            <div class="course-meta">${c.chapter_count||0} chương · ${c.video_count||0} bài</div>
          </div>
          <i class="fas fa-chevron-right course-chevron"></i>
        </div>
        <div class="chapters-container hidden" id="chs-${c.id}"></div>
      </div>`
    }).join('')}`
}

function filterCourses(q) {
  const filtered = q.trim() ? allCourses.filter(c => c.title.toLowerCase().includes(q.toLowerCase())) : allCourses
  renderCoursesNav(filtered)
}

async function selectCourse(courseId, el) {
  const wasActive = el.classList.contains('active')
  // Close all
  document.querySelectorAll('.course-item').forEach(e => {
    e.classList.remove('active')
    e.querySelector('.chapters-container')?.classList.add('hidden')
  })
  if (wasActive) { showWelcome(); return }

  el.classList.add('active')
  // Đảm bảo S.courses có dữ liệu
  if (!S.courses || !S.courses.length) S.courses = allCourses
  S.currentCourse = S.courses.find(c => c.id == courseId) // == để tránh lỗi type string vs number

  const chsEl = document.getElementById(`chs-${courseId}`)
  if (!chsEl) {
    // Element không tìm thấy (sidebar chưa ready) — vẫn load chapter
    S.currentChapter = null
    try {
      S.chapters = await apiGet(`/api/courses/${courseId}/chapters`)
      _renderCourseWithChapters(S.currentCourse, S.chapters)
      _updateCourseBreadcrumb(S.currentCourse)
      if (S.chapters.length > 0) _autoSelectChapter(S.chapters[0])
    } catch { showError('Lỗi tải dữ liệu khóa học') }
    return
  }

  chsEl.innerHTML = `<div style="padding:8px 10px"><div class="spinner" style="width:16px;height:16px;border-width:2px"></div></div>`
  chsEl.classList.remove('hidden')

  try {
    S.chapters = await apiGet(`/api/courses/${courseId}/chapters`)
    S.currentChapter = null // reset so overview auto-picks first
    renderChaptersInNav(chsEl, S.chapters)
    _renderCourseWithChapters(S.currentCourse, S.chapters)
    _updateCourseBreadcrumb(S.currentCourse)
    // Auto-select first chapter
    if (S.chapters.length > 0) {
      _autoSelectChapter(S.chapters[0])
    }
  } catch { chsEl.innerHTML = `<p style="font-size:11px;color:var(--danger);padding:8px 10px">Lỗi tải dữ liệu</p>` }
}

function renderChaptersInNav(container, chapters) {
  if (!chapters.length) {
    container.innerHTML = `<p style="font-size:11px;color:var(--text-muted);padding:8px 10px">Chưa có chương</p>`
    return
  }
  container.innerHTML = chapters.map(ch => `
    <div class="chapter-item" data-id="${ch.id}" onclick="selectChapter(${ch.id},this,event)">
      <div class="chapter-item-inner">
        <i class="fas fa-folder"></i>
        <div class="chapter-info">
          <div class="chapter-title">${ch.title}</div>
          <div class="chapter-count">${ch.video_count||0} bài học</div>
        </div>
      </div>
    </div>`).join('')
}

async function selectChapter(chapterId, el, e) {
  e.stopPropagation()
  document.querySelectorAll('.chapter-item').forEach(x => x.classList.remove('active'))
  el.classList.add('active')
  S.currentChapter = S.chapters.find(c => c.id === chapterId)

  // If course overview is in the DOM (inline mode), render inline
  const coChapterList = document.getElementById('co-chapter-list')
  if (coChapterList) {
    selectChapterFromOverview(chapterId)
    return
  }

  // Fallback: standalone video list (legacy)
  setBreadcrumb()
  showChapterLoading()
  try {
    S.videos = await apiGet(`/api/chapters/${chapterId}/videos`)
    _renderVideosInOverview(S.currentChapter, S.videos)
  } catch { showError('Lỗi tải danh sách video') }
}

function setBreadcrumb() {
  const bc = document.getElementById('breadcrumb')
  if (!bc) return
  const parts = []
  if (S.currentCourse) parts.push(S.currentCourse.title)
  if (S.currentChapter) parts.push(S.currentChapter.title)
  bc.innerHTML = `
    <i class="fas fa-home" style="color:var(--text-muted);font-size:13px;flex-shrink:0" onclick="showWelcome()" style="cursor:pointer"></i>
    ${parts.map((p, i) => `<span class="sep">/</span><span class="${i===parts.length-1?'current':''}' style='cursor:${i<parts.length-1?'pointer':'default'};color:${i<parts.length-1?'var(--text-muted)':'var(--text-primary)'}">${p}</span>`).join('')}`
}

function showWelcome() {
  if (carouselTimer) { clearInterval(carouselTimer); carouselTimer = null }
  document.getElementById('main-content').innerHTML = buildWelcome()
  document.getElementById('breadcrumb').innerHTML = `<i class="fas fa-home" style="color:var(--text-muted);font-size:13px"></i><span class="sep">/</span><span class="current">Trang chủ</span>`
  if (allCourses.length) {
    currentFilteredCourses = allCourses
    buildCarousel(allCourses)
    renderHomeCoursesTable(allCourses)
  }
  // Update stats from cache
  const totalVideos = allCourses.reduce((a, c) => a + (c.video_count || 0), 0)
  const el = n => document.getElementById(n)
  if (el('stat-courses')) el('stat-courses').textContent = allCourses.length
  if (el('stat-videos')) el('stat-videos').textContent = totalVideos
  if (el('stat-watched')) el('stat-watched').textContent = '—'
}

function showCourseOverview() {
  const c = S.currentCourse
  if (!c) return

  // If chapters already loaded, auto-select first chapter immediately
  if (S.chapters && S.chapters.length > 0) {
    _renderCourseWithChapters(c, S.chapters)
    // Auto-load first chapter's videos
    const firstChapter = S.chapters[0]
    if (firstChapter && !S.currentChapter) {
      _autoSelectChapter(firstChapter)
    }
    return
  }

  // Show skeleton while loading chapters
  const [bg1, bg2] = courseColor(c.id)
  const bannerStyle = c.thumbnail_url
    ? `background:url('${escHtml(c.thumbnail_url)}') center/cover no-repeat;`
    : `background:linear-gradient(135deg,${bg1},${bg2});`

  document.getElementById('main-content').innerHTML = `
  <div class="fade-in co-wrap">
    <div class="co-banner" style="${bannerStyle}">
      <div class="co-banner-overlay"></div>
      ${!c.thumbnail_url ? `<div class="co-banner-emoji">🎓</div>` : ''}
      <div class="co-banner-content">
        <h2 class="co-title">${escHtml(c.title)}</h2>
        <div class="co-badges">
          <span class="co-badge"><i class="fas fa-layer-group"></i>${c.chapter_count||0} chương</span>
          <span class="co-badge"><i class="fas fa-play-circle"></i>${c.video_count||0} bài học</span>
        </div>
      </div>
    </div>
    ${c.description ? `<div class="co-desc">${escHtml(c.description)}</div>` : ''}
    <div class="co-chapters-area" id="co-chapters-area">
      <div class="loading-screen" style="padding:40px 0">
        <div class="spinner"></div>
        <p style="font-size:13px;margin-top:8px;color:var(--text-muted)">Đang tải nội dung...</p>
      </div>
    </div>
  </div>`

  _updateCourseBreadcrumb(c)
}

function _updateCourseBreadcrumb(c) {
  const bc = document.getElementById('breadcrumb')
  if (!bc) return
  bc.innerHTML = `
    <i class="fas fa-home" style="color:var(--text-muted);font-size:13px;cursor:pointer" onclick="showWelcome()"></i>
    <span class="sep">/</span>
    <span class="current">${escHtml(c.title)}</span>`
}

function _renderCourseWithChapters(c, chapters) {
  const [bg1, bg2] = courseColor(c.id)
  const bannerStyle = c.thumbnail_url
    ? `background:url('${escHtml(c.thumbnail_url)}') center/cover no-repeat;`
    : `background:linear-gradient(135deg,${bg1},${bg2});`

  document.getElementById('main-content').innerHTML = `
  <div class="fade-in co-wrap">
    <div class="co-banner" style="${bannerStyle}">
      <div class="co-banner-overlay"></div>
      ${!c.thumbnail_url ? `<div class="co-banner-emoji">🎓</div>` : ''}
      <div class="co-banner-content">
        <h2 class="co-title">${escHtml(c.title)}</h2>
        <div class="co-badges">
          <span class="co-badge"><i class="fas fa-layer-group"></i>${c.chapter_count||0} chương</span>
          <span class="co-badge"><i class="fas fa-play-circle"></i>${c.video_count||0} bài học</span>
        </div>
      </div>
    </div>
    ${c.description ? `<div class="co-desc">${escHtml(c.description)}</div>` : ''}
    <div class="co-chapters-area" id="co-chapters-area">
      ${_buildChaptersBlock(chapters)}
    </div>
  </div>`

  _updateCourseBreadcrumb(c)
}

function _buildChaptersBlock(chapters) {
  if (!chapters || !chapters.length) {
    return `<div class="empty-state" style="padding:32px 0">
      <span class="empty-icon">📂</span>
      <p style="font-size:13px;color:var(--text-muted)">Khóa học chưa có nội dung</p>
    </div>`
  }
  return `
    <div class="co-chapters-header">
      <i class="fas fa-layer-group" style="color:var(--primary);font-size:13px"></i>
      <span>Nội dung khóa học</span>
      <span class="count-badge">${chapters.length} chương</span>
    </div>
    <div class="co-chapter-list" id="co-chapter-list">
      ${chapters.map((ch, i) => `
        <div class="co-chapter-item${S.currentChapter?.id === ch.id ? ' active' : ''}"
          id="co-ch-${ch.id}"
          onclick="selectChapterFromOverview(${ch.id})">
          <div class="co-chapter-num">${i+1}</div>
          <div class="co-chapter-info">
            <div class="co-chapter-title">${escHtml(ch.title)}</div>
            <div class="co-chapter-meta">
              <i class="fas fa-film"></i>${ch.video_count||0} bài học
            </div>
          </div>
          <div class="co-chapter-arrow">
            <i class="fas fa-chevron-right"></i>
          </div>
        </div>`).join('')}
    </div>
    <!-- Video list area (loads below chapters) -->
    <div class="co-video-area" id="co-video-area"></div>`
}

async function _autoSelectChapter(chapter) {
  S.currentChapter = chapter
  // Mark active in sidebar
  document.querySelectorAll('.chapter-item').forEach(x => x.classList.remove('active'))
  const sidebarCh = document.querySelector(`.chapter-item[data-id="${chapter.id}"]`)
  if (sidebarCh) sidebarCh.classList.add('active')
  // Load videos
  try {
    S.videos = await apiGet(`/api/chapters/${chapter.id}/videos`)
    _renderVideosInOverview(chapter, S.videos)
    _highlightChapterItem(chapter.id)
  } catch {
    const va = document.getElementById('co-video-area')
    if (va) va.innerHTML = `<p style="color:var(--danger);font-size:13px;padding:12px 0">Lỗi tải bài học</p>`
  }
}

async function selectChapterFromOverview(chapterId) {
  const chapter = S.chapters.find(c => c.id === chapterId)
  if (!chapter) return
  S.currentChapter = chapter

  // Update breadcrumb
  const bc = document.getElementById('breadcrumb')
  if (bc && S.currentCourse) {
    bc.innerHTML = `
      <i class="fas fa-home" style="color:var(--text-muted);font-size:13px;cursor:pointer" onclick="showWelcome()"></i>
      <span class="sep">/</span>
      <span style="color:var(--text-muted);cursor:pointer;font-size:13px" onclick="showCourseOverview()">${escHtml(S.currentCourse.title)}</span>
      <span class="sep">/</span>
      <span class="current">${escHtml(chapter.title)}</span>`
  }

  // Highlight sidebar chapter
  document.querySelectorAll('.chapter-item').forEach(x => x.classList.remove('active'))
  const sidebarCh = document.querySelector(`.chapter-item[data-id="${chapterId}"]`)
  if (sidebarCh) sidebarCh.classList.add('active')

  // Highlight chapter row in overview
  _highlightChapterItem(chapterId)

  // Show loading in video area
  const va = document.getElementById('co-video-area')
  if (va) va.innerHTML = `<div style="display:flex;align-items:center;gap:10px;padding:16px 0;color:var(--text-muted);font-size:13px"><div class="spinner" style="width:16px;height:16px;border-width:2px"></div>Đang tải bài học...</div>`

  try {
    S.videos = await apiGet(`/api/chapters/${chapterId}/videos`)
    _renderVideosInOverview(chapter, S.videos)
  } catch {
    if (va) va.innerHTML = `<p style="color:var(--danger);font-size:13px;padding:12px 0"><i class="fas fa-exclamation-triangle"></i> Lỗi tải bài học</p>`
  }
}

function _highlightChapterItem(chapterId) {
  document.querySelectorAll('.co-chapter-item').forEach(el => {
    el.classList.toggle('active', el.id === `co-ch-${chapterId}`)
  })
}

function _renderVideosInOverview(chapter, videos) {
  const va = document.getElementById('co-video-area')
  if (!va) return

  if (!videos || !videos.length) {
    va.innerHTML = `<div class="empty-state" style="padding:24px 0">
      <span class="empty-icon">🎬</span>
      <p style="font-size:13px;color:var(--text-muted)">Chương này chưa có bài học nào</p>
    </div>`
    return
  }

  va.innerHTML = `
    <div class="co-video-header">
      <i class="fas fa-play-circle" style="color:var(--primary);font-size:13px"></i>
      <span>${escHtml(chapter.title)}</span>
      <span class="count-badge">${videos.length} bài</span>
    </div>
    <div class="co-video-list">
      ${videos.map((v, i) => {
        const watched = v.watched
        return `
        <div class="co-video-item${watched ? ' watched' : ''}"
          onclick="watchVideo(${v.id}, \`${escHtml(v.title)}\`, ${v.chapter_id})">
          <div class="co-video-num ${watched ? 'is-watched' : ''}">
            ${watched ? '<i class="fas fa-check"></i>' : (i+1)}
          </div>
          <div class="co-video-info">
            <div class="co-video-title">${escHtml(v.title)}</div>
            <div class="co-video-meta">
              ${v.duration ? `<span><i class="fas fa-clock"></i>${v.duration}</span>` : ''}
              <span class="${watched ? 'text-success' : ''}">${watched ? '<i class="fas fa-check-circle"></i> Đã xem' : '<i class="far fa-circle"></i> Chưa xem'}</span>
            </div>
          </div>
          <button class="co-video-play" onclick="event.stopPropagation();watchVideo(${v.id}, \`${escHtml(v.title)}\`, ${v.chapter_id})">
            <i class="fas fa-play"></i>
          </button>
        </div>`
      }).join('')}
    </div>`
}

// Keep legacy renderVideoList for back-nav from watch page
function renderVideoList() {
  const ch = S.currentChapter
  const videos = S.videos
  document.getElementById('breadcrumb').innerHTML = `
    <i class="fas fa-home" style="color:var(--text-muted);font-size:13px;cursor:pointer" onclick="showWelcome()"></i>
    <span class="sep">/</span>
    <span style="color:var(--text-muted);cursor:pointer;font-size:13px" onclick="showCourseOverviewFromBack()">${S.currentCourse?.title}</span>
    <span class="sep">/</span>
    <span class="current">${ch?.title}</span>`

  // Use the new course overview with chapters
  showCourseOverviewFromBack()
}

async function showCourseOverviewFromBack() {
  if (!S.currentCourse) { showWelcome(); return }
  if (!S.chapters || !S.chapters.length) {
    try {
      S.chapters = await apiGet(`/api/courses/${S.currentCourse.id}/chapters`)
    } catch {}
  }
  _renderCourseWithChapters(S.currentCourse, S.chapters)
  if (S.currentChapter && S.videos) {
    _highlightChapterItem(S.currentChapter.id)
    _renderVideosInOverview(S.currentChapter, S.videos)
  } else if (S.chapters && S.chapters.length) {
    _autoSelectChapter(S.chapters[0])
  }
}

function showChapterLoading() {
  document.getElementById('main-content').innerHTML = `
  <div class="loading-screen"><div class="spinner spinner-lg"></div><p>Đang tải bài học...</p></div>`
}

function showError(msg) {
  document.getElementById('main-content').innerHTML = `
  <div class="empty-state">
    <i class="fas fa-exclamation-triangle empty-icon" style="color:var(--danger)"></i>
    <h3>${msg}</h3>
  </div>`
}

function buildVideoCard(v, i) {
  const watched = v.watched
  return `
  <div class="video-card${watched ? ' watched' : ''}" onclick="watchVideo(${v.id}, \`${escHtml(v.title)}\`, ${v.chapter_id})">
    <div class="${watched ? 'video-thumb-watched video-thumb-num' : 'video-thumb-num'}">
      ${watched ? '<i class="fas fa-check"></i>' : `${i+1}`}
    </div>
    <div class="video-info">
      <div class="video-title">${v.title}</div>
      <div class="video-meta">
        ${v.duration ? `<span class="video-duration"><i class="fas fa-clock"></i>${v.duration}</span>` : ''}
        <span class="video-status ${watched ? 'watched' : 'unwatched'}">
          ${watched ? '<i class="fas fa-check-circle"></i> Đã xem' : '<i class="far fa-circle"></i> Chưa xem'}
        </span>
      </div>
    </div>
    <div class="play-btn"><i class="fas fa-play"></i></div>
  </div>`
}

function watchVideo(videoId, title, chapterId) {
  S.currentVideo = { id: videoId, title, chapter_id: chapterId }
  go(`/watch/${videoId}`)
}

// ═══════════════════════════════════════════════════
//  WATCH PAGE — Secure Video Player
// ═══════════════════════════════════════════════════
async function renderWatch() {
  const v = S.currentVideo
  if (!v) { go('/'); return }

  const isWatched = S.videos?.find(x => x.id === v.id)?.watched

  document.getElementById('app').innerHTML = `
  <div class="watch-layout">
    <header class="watch-topbar">
      <button class="btn btn-ghost btn-sm" onclick="goBackFromWatch()" title="Quay lại">
        <i class="fas fa-arrow-left"></i>
        <span style="display:none" class="back-label"> Quay lại</span>
      </button>
      <div style="flex:1;min-width:0;margin:0 10px">
        <div style="font-size:14px;font-weight:600;color:var(--text-primary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escHtml(v.title)}</div>
        ${S.currentCourse ? `<div style="font-size:11px;color:var(--text-muted);margin-top:1px">${escHtml(S.currentCourse.title)}${S.currentChapter ? ' <span style="opacity:.4">·</span> ' + escHtml(S.currentChapter.title) : ''}</div>` : ''}
      </div>
      <div style="display:flex;align-items:center;gap:6px">
        <button class="btn btn-ghost btn-sm" onclick="togglePlaylist()" title="Danh sách bài">
          <i class="fas fa-list-ul"></i>
        </button>
        <button class="btn btn-ghost btn-sm" onclick="logout()" title="Đăng xuất">
          <i class="fas fa-sign-out-alt"></i>
        </button>
      </div>
    </header>

    <div class="watch-body">
      <div class="watch-player-wrap">
        <div class="player-container" id="player-container">
          <!-- Loading overlay -->
          <div id="player-loading" style="position:absolute;inset:0;background:#020811;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:16px;z-index:10;transition:opacity .4s">
            <div style="width:52px;height:52px;border-radius:14px;background:linear-gradient(135deg,#2563eb,#6366f1);display:flex;align-items:center;justify-content:center;box-shadow:0 8px 24px rgba(79,142,247,.35)">
              <i class="fas fa-graduation-cap" style="color:#fff;font-size:22px"></i>
            </div>
            <div class="spinner spinner-lg"></div>
            <p id="player-status" style="font-size:13px;color:#475569;text-align:center">Đang khởi tạo video...</p>
          </div>
          <!-- Secure iframe - no direct Drive ID exposed -->
          <iframe id="video-iframe" src="" allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
            allowfullscreen
            style="position:absolute;inset:0;width:100%;height:100%;opacity:0;transition:opacity 0.5s;border:none"
            onload="onIframeLoad()">
          </iframe>
          <!-- Security shield: block right-click/drag/inspect on video area -->
          <div id="player-shield"
            style="position:absolute;inset:0;z-index:6;cursor:default;pointer-events:none"
            oncontextmenu="return false"
            ondragstart="return false">
          </div>
        </div>

        <div class="player-info">
          <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:12px">
            <h2 style="font-size:16px;font-weight:700;color:var(--text-primary);line-height:1.4;flex:1">${escHtml(v.title)}</h2>
            ${isWatched
              ? `<div style="display:flex;align-items:center;gap:6px;background:rgba(16,185,129,.1);border:1px solid rgba(16,185,129,.2);padding:5px 12px;border-radius:20px;flex-shrink:0">
                  <i class="fas fa-check-circle" style="color:var(--success);font-size:12px"></i>
                  <span style="font-size:11px;color:var(--success);font-weight:600">Đã xem</span>
                </div>`
              : ''
            }
          </div>

          <div class="watch-actions">
            <button class="btn btn-secondary btn-sm ${isWatched ? 'hidden' : ''}" id="watched-btn" onclick="markWatched(${v.id})">
              <i class="fas fa-check"></i> Đánh dấu đã xem
            </button>
            <button class="btn btn-ghost btn-sm" onclick="togglePlaylist()">
              <i class="fas fa-list-ul"></i> Danh sách bài
            </button>
          </div>

          <div id="watched-note" class="progress-section ${isWatched ? '' : 'hidden'}">
            <div class="progress-icon"><i class="fas fa-check-circle"></i></div>
            <div>
              <div style="font-size:13px;font-weight:600;color:var(--success)">Hoàn thành bài học!</div>
              <div style="font-size:12px;color:var(--text-muted);margin-top:2px">Bạn đã xem xong bài học này</div>
            </div>
          </div>
        </div>
      </div>

      <div class="playlist-sidebar" id="playlist-sidebar">
        <div class="playlist-header">
          <h3><i class="fas fa-list-ul" style="color:var(--primary);margin-right:7px;font-size:12px"></i>Danh sách bài</h3>
          <span class="playlist-count" id="playlist-count">...</span>
        </div>
        <div class="playlist-items" id="playlist-items">
          <div class="loading-screen" style="padding:30px"><div class="spinner"></div></div>
        </div>
      </div>
    </div>
  </div>`

  // Block context menu on the watch page
  document.addEventListener('contextmenu', blockCtx)

  // Load video via secure token (Drive ID never exposed to frontend)
  loadSecureVideo(v.id)

  // Load playlist
  if (v.chapter_id) loadPlaylist(v.chapter_id)
}

function goBackFromWatch() {
  cleanupWatch()
  if (carouselTimer) { clearInterval(carouselTimer); carouselTimer = null }
  go('/')
}

// Cleanup khi rời trang watch
function cleanupWatch() {
  document.removeEventListener('contextmenu', blockCtx)
}

function blockCtx(e) {
  const iframe = document.getElementById('video-iframe')
  if (iframe) e.preventDefault()
}

async function loadSecureVideo(videoId) {
  const statusEl = document.getElementById('player-status')
  try {
    if (statusEl) statusEl.textContent = 'Đang xác thực...'
    // Get secure token from backend — Drive file ID never sent to client
    const data = await apiGet(`/api/video/${videoId}/token`)
    if (!data.token) throw new Error('No token')
    if (statusEl) statusEl.textContent = 'Đang kết nối đến video...'
    const iframe = document.getElementById('video-iframe')
    if (iframe) iframe.src = `/api/video/embed/${data.token}`
  } catch (err) {
    const loading = document.getElementById('player-loading')
    if (loading) loading.innerHTML = `
      <div style="width:52px;height:52px;border-radius:14px;background:rgba(248,113,113,.1);border:1px solid rgba(248,113,113,.2);display:flex;align-items:center;justify-content:center;margin-bottom:4px">
        <i class="fas fa-exclamation-circle" style="color:var(--danger);font-size:22px"></i>
      </div>
      <p style="font-size:14px;font-weight:600;color:var(--text-primary)">Không thể tải video</p>
      <p style="font-size:12px;color:var(--text-muted);text-align:center;max-width:260px;line-height:1.6">
        ${err.response?.status === 404 ? 'Video không tồn tại hoặc đã bị xóa.' : 'Đã có lỗi xảy ra. Vui lòng thử lại.'}
      </p>
      <button class="btn btn-primary btn-sm" onclick="loadSecureVideo(${videoId})" style="margin-top:4px">
        <i class="fas fa-redo"></i> Thử lại
      </button>`
  }
}

function onIframeLoad() {
  // The embed page itself handles the loading UI
  // Here we just fade in the iframe container
  const loading = document.getElementById('player-loading')
  const iframe = document.getElementById('video-iframe')
  if (iframe) iframe.style.opacity = '1'
  // Hide outer loading overlay after a short delay to let inner page settle
  if (loading) {
    setTimeout(() => {
      loading.style.opacity = '0'
      setTimeout(() => { loading.style.display = 'none' }, 400)
    }, 800)
  }
}

async function markWatched(videoId) {
  try {
    await apiPost(`/api/videos/${videoId}/watched`, {})
    const btn = document.getElementById('watched-btn')
    const note = document.getElementById('watched-note')
    if (btn) { btn.classList.add('hidden') }
    if (note) { note.classList.remove('hidden') }
    // Update video card in list if we go back
    const v = S.videos.find(x => x.id === videoId)
    if (v) v.watched = 1
    toast('Đã đánh dấu hoàn thành bài học!', 'success')
  } catch { toast('Không thể lưu tiến độ', 'error') }
}

async function loadPlaylist(chapterId) {
  try {
    const videos = await apiGet(`/api/chapters/${chapterId}/videos`)
    const container = document.getElementById('playlist-items')
    const countEl = document.getElementById('playlist-count')
    if (countEl) countEl.textContent = `${videos.length} bài`
    if (!container) return
    container.innerHTML = videos.map((v, i) => `
      <div class="playlist-item${v.id === S.currentVideo?.id ? ' active' : ''}"
           onclick="switchVideo(${v.id},\`${escHtml(v.title)}\`,${v.chapter_id})">
        <div class="playlist-idx">
          ${v.id === S.currentVideo?.id
            ? '<i class="fas fa-play" style="font-size:9px"></i>'
            : v.watched ? '<i class="fas fa-check" style="font-size:9px;color:var(--success)"></i>' : i+1}
        </div>
        <div class="playlist-item-info">
          <div class="playlist-item-title">${v.title}</div>
          ${v.duration ? `<div class="playlist-item-duration"><i class="fas fa-clock" style="font-size:10px;margin-right:3px"></i>${v.duration}</div>` : ''}
        </div>
      </div>`).join('')
  } catch {}
}

function switchVideo(id, title, chapterId) {
  cleanupWatch()
  S.currentVideo = { id, title, chapter_id: chapterId }
  window.history.pushState({}, '', `/watch/${id}`)
  renderWatch()
}

function togglePlaylist() {
  document.getElementById('playlist-sidebar')?.classList.toggle('open')
}

// ═══════════════════════════════════════════════════
//  ADMIN
// ═══════════════════════════════════════════════════
function renderAdmin() {
  if (S.user?.role !== 'admin') { go('/'); return }
  document.getElementById('app').innerHTML = `
  <div class="admin-layout">
    <aside class="admin-sidebar">
      <div class="sidebar-logo" style="padding:16px">
        <div class="sidebar-logo-icon"><i class="fas fa-cog"></i></div>
        <div class="sidebar-logo-text">
          <div class="brand">Quản trị</div>
          <div class="tagline">EduDrive Admin</div>
        </div>
      </div>
      <nav class="admin-nav">
        <button class="admin-nav-item active" id="anav-courses" onclick="adminTab('courses',this)">
          <i class="fas fa-graduation-cap"></i> Khóa học
        </button>
        <button class="admin-nav-item" id="anav-users" onclick="adminTab('users',this)">
          <i class="fas fa-users"></i> Người dùng
        </button>
        <button class="admin-nav-item" id="anav-import" onclick="adminTab('import',this)">
          <i class="fas fa-file-import"></i> Import
        </button>
      </nav>
      <div style="padding:12px;border-top:1px solid var(--border-subtle);margin-top:auto">
        <button class="admin-nav-item w-full" onclick="go('/')">
          <i class="fas fa-arrow-left"></i> Về trang học
        </button>
      </div>
    </aside>

    <div class="admin-content-wrap">
      <header class="admin-topbar">
        <h1 id="admin-page-title">Quản lý Khóa học</h1>
        <div id="admin-topbar-action"></div>
      </header>
      <main class="admin-content" id="admin-content">
        <div class="loading-screen"><div class="spinner spinner-lg"></div></div>
      </main>
    </div>
  </div>`
  adminTab('courses', document.getElementById('anav-courses'))
}

function adminTab(tab, btn) {
  document.querySelectorAll('.admin-nav-item').forEach(el => el.classList.remove('active'))
  btn.classList.add('active')
  const titles = { courses: 'Quản lý Khóa học', users: 'Quản lý Người dùng', import: 'Import Dữ liệu' }
  document.getElementById('admin-page-title').textContent = titles[tab]
  if (tab === 'courses') loadAdminCourses()
  if (tab === 'users') loadAdminUsers()
  if (tab === 'import') renderImport()
}

// ── Admin: Courses ─────────────────────────────────
async function loadAdminCourses() {
  const content = document.getElementById('admin-content')
  const action = document.getElementById('admin-topbar-action')
  action.innerHTML = `<button class="btn btn-primary btn-sm" onclick="modalCourse()"><i class="fas fa-plus"></i> Thêm khóa học</button>`
  content.innerHTML = `<div class="loading-screen"><div class="spinner spinner-lg"></div></div>`
  try {
    const courses = await apiGet('/api/courses')
    S.courses = courses
    if (!courses.length) {
      content.innerHTML = `<div class="empty-state"><span class="empty-icon">🎓</span><h3>Chưa có khóa học</h3><p>Nhấn "Thêm khóa học" để bắt đầu</p></div>`
      return
    }
    content.innerHTML = `<div style="max-width:900px;margin:0 auto"><p style="font-size:13px;color:var(--text-muted);margin-bottom:16px">${courses.length} khóa học</p>${courses.map(c => buildAdminCourseCard(c)).join('')}</div>`
  } catch (err) {
    content.innerHTML = `<div class="empty-state"><span class="empty-icon">⚠️</span><h3>Lỗi tải dữ liệu</h3></div>`
  }
}

function buildAdminCourseCard(c) {
  const [bg1, bg2] = courseColor(c.id)
  return `
  <div class="admin-course-card" id="acc-${c.id}">
    <div class="admin-course-header">
      <div class="admin-course-icon" style="${c.thumbnail_url ? `background:url('${escHtml(c.thumbnail_url)}') center/cover no-repeat;` : `background:linear-gradient(135deg,${bg1},${bg2});`}">
        ${!c.thumbnail_url ? '🎓' : ''}
      </div>
      <div class="admin-course-info">
        <div class="admin-course-title">${escHtml(c.title)}</div>
        <div class="admin-course-meta">${c.chapter_count||0} chương · ${c.video_count||0} bài học${c.thumbnail_url ? ' · <span style="color:var(--success)"><i class="fas fa-image"></i> Banner</span>' : ''}</div>
      </div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end">
        <button class="btn btn-secondary btn-xs" onclick="toggleAdminChapters(${c.id})">
          <i class="fas fa-list"></i> Chương
        </button>
        <button class="btn btn-xs" style="background:rgba(99,102,241,0.1);color:var(--text-accent);border:1px solid rgba(99,102,241,0.2)" onclick="modalCourse(${c.id})">
          <i class="fas fa-edit"></i>
        </button>
        <button class="btn btn-danger btn-xs" onclick="deleteCourse(${c.id})">
          <i class="fas fa-trash"></i>
        </button>
      </div>
    </div>
    <div class="admin-chapter-section hidden" id="acs-${c.id}">
      <div class="admin-chapter-header">
        <span class="admin-chapter-title">Danh sách chương</span>
        <button class="btn btn-xs" style="background:rgba(16,185,129,0.1);color:#6ee7b7;border:1px solid rgba(16,185,129,0.2)" onclick="modalChapter(${c.id})">
          <i class="fas fa-plus"></i> Thêm chương
        </button>
      </div>
      <div id="acl-${c.id}"><div style="padding:12px 16px"><div class="spinner" style="width:14px;height:14px;border-width:2px"></div></div></div>
    </div>
  </div>`
}

async function toggleAdminChapters(courseId) {
  const section = document.getElementById(`acs-${courseId}`)
  if (section.classList.contains('hidden')) {
    section.classList.remove('hidden')
    try {
      const chapters = await apiGet(`/api/courses/${courseId}/chapters`)
      const listEl = document.getElementById(`acl-${courseId}`)
      listEl.innerHTML = chapters.length ? chapters.map(ch => `
        <div class="chapter-row" id="chr-${ch.id}">
          <i class="fas fa-folder"></i>
          <div class="chapter-row-info">
            <div class="chapter-row-title">${ch.title}</div>
            <div class="chapter-row-count">${ch.video_count||0} video</div>
          </div>
          <div style="display:flex;gap:4px;margin-left:auto;flex-shrink:0">
            <button class="btn btn-xs" style="background:rgba(6,182,212,0.1);color:#67e8f9;border:1px solid rgba(6,182,212,0.2)" onclick="toggleAdminVideos(${ch.id})">
              <i class="fas fa-video"></i>
            </button>
            <button class="btn btn-xs" style="background:rgba(16,185,129,0.1);color:#6ee7b7;border:1px solid rgba(16,185,129,0.2)" onclick="modalVideo(${ch.id})">
              <i class="fas fa-plus"></i>
            </button>
            <button class="btn btn-xs" style="background:rgba(99,102,241,0.1);color:var(--text-accent);border:1px solid rgba(99,102,241,0.2)" onclick="modalChapter(${courseId},${ch.id})">
              <i class="fas fa-edit"></i>
            </button>
            <button class="btn btn-danger btn-xs" onclick="deleteChapter(${ch.id},${courseId})">
              <i class="fas fa-trash"></i>
            </button>
          </div>
        </div>
        <div class="hidden" id="avl-${ch.id}"></div>`).join('')
        : '<p style="font-size:12px;color:var(--text-muted);padding:12px 16px">Chưa có chương nào</p>'
    } catch { document.getElementById(`acl-${courseId}`).innerHTML = '<p style="font-size:12px;color:var(--danger);padding:12px">Lỗi tải dữ liệu</p>' }
  } else { section.classList.add('hidden') }
}

async function toggleAdminVideos(chapterId) {
  const container = document.getElementById(`avl-${chapterId}`)
  if (container.classList.contains('hidden')) {
    container.classList.remove('hidden')
    container.innerHTML = `<div style="padding:8px 16px 8px 32px"><div class="spinner" style="width:14px;height:14px;border-width:2px"></div></div>`
    try {
      // API trả về youtube_id (chỉ admin thấy) — field này chỉ dùng trong admin panel
      const videos = await apiGet(`/api/chapters/${chapterId}/videos?admin=1`)
      container.innerHTML = videos.length ? videos.map(v => `
        <div class="video-row">
          <i class="fas fa-play-circle"></i>
          <div class="video-row-info">
            <div class="video-row-title">${escHtml(v.title)}</div>
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:2px">
              ${v.duration ? `<div class="video-row-duration"><i class="fas fa-clock" style="font-size:10px;margin-right:3px"></i>${escHtml(v.duration)}</div>` : ''}
              <!-- Badge Drive -->
              <span style="font-size:10px;padding:1px 6px;border-radius:4px;background:rgba(66,133,244,.15);color:#7eb3ff;border:1px solid rgba(66,133,244,.2)">
                <i class="fab fa-google-drive" style="margin-right:3px"></i>Drive
              </span>
              <!-- Badge YouTube (chỉ hiện nếu có backup) -->
              ${v.has_youtube ? `
              <span style="font-size:10px;padding:1px 6px;border-radius:4px;background:rgba(255,0,0,.1);color:#f87171;border:1px solid rgba(255,0,0,.2)">
                <i class="fab fa-youtube" style="margin-right:3px"></i>YT Backup
              </span>` : `
              <span style="font-size:10px;padding:1px 6px;border-radius:4px;background:rgba(100,116,139,.1);color:#64748b;border:1px solid rgba(100,116,139,.2)">
                Chưa có YT backup
              </span>`}
            </div>
          </div>
          <div style="display:flex;gap:4px;margin-left:auto;flex-shrink:0">
            <button class="btn btn-xs" style="background:rgba(99,102,241,0.1);color:var(--text-accent);border:1px solid rgba(99,102,241,0.2)"
              onclick='modalVideo(${chapterId},${v.id},${JSON.stringify({title:v.title,drive_file_id:v.drive_file_id||"",youtube_id:v.youtube_id||"",duration:v.duration||"",description:v.description||"",sort_order:v.sort_order||0})})'>
              <i class="fas fa-edit"></i> Sửa
            </button>
            <button class="btn btn-danger btn-xs" onclick="deleteVideo(${v.id},${chapterId})">
              <i class="fas fa-trash"></i>
            </button>
          </div>
        </div>`).join('')
        : '<p style="font-size:11px;color:var(--text-muted);padding:8px 16px 8px 32px">Chưa có video</p>'
    } catch { container.innerHTML = '<p style="font-size:11px;color:var(--danger);padding:8px 16px 8px 32px">Lỗi tải danh sách</p>' }
  } else { container.classList.add('hidden') }
}

// ── Admin: Users ───────────────────────────────────
async function loadAdminUsers() {
  const content = document.getElementById('admin-content')
  const action = document.getElementById('admin-topbar-action')
  action.innerHTML = `<button class="btn btn-primary btn-sm" onclick="modalUser()"><i class="fas fa-plus"></i> Thêm người dùng</button>`
  content.innerHTML = `<div class="loading-screen"><div class="spinner spinner-lg"></div></div>`
  try {
    const users = await apiGet('/api/users')
    content.innerHTML = `<div style="max-width:700px;margin:0 auto">
      <p style="font-size:13px;color:var(--text-muted);margin-bottom:16px">${users.length} tài khoản</p>
      ${users.map(u => `
        <div class="user-list-card">
          <div class="user-list-avatar">${u.username[0].toUpperCase()}</div>
          <div style="flex:1;min-width:0">
            <div class="user-list-name">${u.username}</div>
            <div class="user-list-meta">
              <span class="role-badge ${u.role==='admin'?'role-admin':'role-viewer'}">${u.role==='admin'?'👑 Admin':'👤 Viewer'}</span>
              <span style="margin-left:8px">Tham gia ${new Date(u.created_at).toLocaleDateString('vi-VN')}</span>
            </div>
          </div>
          <div style="display:flex;gap:6px">
            <button class="btn btn-secondary btn-xs" onclick="modalChangePwd(${u.id})">
              <i class="fas fa-key"></i> Đổi MK
            </button>
            ${u.id!==1?`<button class="btn btn-danger btn-xs" onclick="deleteUser(${u.id})"><i class="fas fa-trash"></i></button>`:''}
          </div>
        </div>`).join('')}
    </div>`
  } catch { content.innerHTML = `<div class="empty-state"><span class="empty-icon">⚠️</span><h3>Lỗi tải dữ liệu</h3></div>` }
}

// ── Admin: Import ──────────────────────────────────
function renderImport() {
  const content = document.getElementById('admin-content')
  document.getElementById('admin-topbar-action').innerHTML = ''
  content.innerHTML = `
  <div style="max-width:800px;margin:0 auto">
    <div class="import-card">
      <h3><i class="fas fa-link" style="color:var(--primary)"></i> Lấy ID từ Google Drive</h3>
      <p>Dán link Google Drive để tự động trích xuất File ID</p>
      <div style="display:flex;gap:8px;margin-bottom:0">
        <input type="text" id="drive-link-inp" class="form-input-dark" style="flex:1" placeholder="https://drive.google.com/file/d/...">
        <button class="btn btn-primary btn-sm" onclick="extractId()"><i class="fas fa-magic"></i> Lấy ID</button>
      </div>
      <div id="extract-result" class="hidden" style="margin-top:12px;padding:12px;background:var(--bg-input);border:1px solid var(--border);border-radius:var(--radius-sm)"></div>
    </div>

    <div class="import-card">
      <h3><i class="fas fa-upload" style="color:var(--success)"></i> Import video hàng loạt</h3>
      <p>Paste JSON danh sách video để import nhanh vào một chương</p>
      <div style="font-size:12px;color:var(--text-muted);margin-bottom:8px">Định dạng JSON:</div>
      <div class="code-block">[
  {"title": "Bài 1 (Drive)", "drive_file_id": "DRIVE_FILE_ID", "youtube_id": "YT_ID_backup", "duration": "10:30"},
  {"title": "Bài 2 (YouTube only)", "drive_file_id": "", "youtube_id": "https://youtu.be/VIDEO_ID", "duration": "15:00"},
  {"title": "Bài 3 (Drive only)", "drive_file_id": "DRIVE_FILE_ID", "youtube_id": "", "duration": "08:45"}
]</div>
      <p style="font-size:11px;color:var(--text-muted);margin:4px 0 8px">
        drive_file_id và youtube_id đều <b>không bắt buộc</b>, nhưng phải có ít nhất 1 nguồn.
      </p>
      <div class="modal-form-group">
        <label class="modal-label">Chọn chương đích</label>
        <select id="imp-chapter" class="form-input-dark">
          <option value="">-- Đang tải... --</option>
        </select>
      </div>
      <div class="modal-form-group">
        <label class="modal-label">Dữ liệu JSON</label>
        <textarea id="imp-json" class="form-input-dark" rows="6" placeholder='[{"title":"...","drive_file_id":"DRIVE_ID hoặc bỏ trống","youtube_id":"YT_link hoặc bỏ trống","duration":"10:30"}]'></textarea>
      </div>
      <button class="btn btn-primary btn-sm" onclick="importVideos()"><i class="fas fa-file-import"></i> Import</button>
      <div id="imp-result" class="hidden" style="margin-top:12px"></div>
    </div>

    <div class="import-card">
      <h3><i class="fas fa-info-circle" style="color:var(--accent2)"></i> Hướng dẫn lấy Drive File ID</h3>
      <div style="display:flex;flex-direction:column;gap:12px;margin-top:4px">
        ${[
          ['Mở file video trên Google Drive, nhấn chuột phải → <strong style="color:var(--text-primary)">Chia sẻ</strong>'],
          ['Đặt quyền truy cập: <strong style="color:var(--text-primary)">Bất kỳ ai có liên kết</strong> → Người xem'],
          ['Copy link → Dán vào ô phía trên → Click <strong style="color:var(--text-primary)">Lấy ID</strong>'],
          ['Link dạng: <code style="background:var(--bg-input);padding:2px 6px;border-radius:4px;color:#86efac;font-size:11px">drive.google.com/file/d/<strong>FILE_ID</strong>/view</code>']
        ].map(([txt], i) => `
        <div style="display:flex;gap:12px;align-items:flex-start">
          <div style="width:22px;height:22px;border-radius:50%;background:rgba(99,102,241,0.2);color:var(--text-accent);font-size:11px;font-weight:700;display:flex;align-items:center;justify-content:center;flex-shrink:0">${i+1}</div>
          <p style="font-size:13px;line-height:1.6">${txt}</p>
        </div>`).join('')}
      </div>
    </div>
  </div>`

  // Load chapters
  apiGet('/api/courses').then(courses => {
    const sel = document.getElementById('imp-chapter')
    if (!sel) return
    sel.innerHTML = '<option value="">-- Chọn chương --</option>'
    Promise.all(courses.map(c => apiGet(`/api/courses/${c.id}/chapters`).then(chs => ({ c, chs }))))
      .then(results => {
        results.forEach(({ c, chs }) => {
          if (chs.length) {
            const og = document.createElement('optgroup')
            og.label = c.title
            chs.forEach(ch => {
              const opt = document.createElement('option')
              opt.value = ch.id
              opt.textContent = ch.title
              og.appendChild(opt)
            })
            sel.appendChild(og)
          }
        })
      })
  })
}

function extractId() {
  const link = document.getElementById('drive-link-inp').value.trim()
  const res = document.getElementById('extract-result')
  const fileM = link.match(/\/file\/d\/([a-zA-Z0-9_-]+)/) || link.match(/[?&]id=([a-zA-Z0-9_-]+)/)
  const folderM = link.match(/\/folders\/([a-zA-Z0-9_-]+)/)
  if (fileM) {
    const id = fileM[1]
    res.innerHTML = `
      <div style="display:flex;align-items:center;gap:8px;margin-bottom:6px">
        <i class="fas fa-check-circle" style="color:var(--success);font-size:13px"></i>
        <span style="font-size:12px;font-weight:600;color:var(--success)">Lấy File ID thành công!</span>
      </div>
      <div style="display:flex;align-items:center;gap:8px;background:var(--bg-input);border:1px solid var(--border);border-radius:var(--r-sm);padding:10px 12px">
        <code style="color:#86efac;font-size:13px;flex:1;word-break:break-all;font-family:monospace">${id}</code>
        <button class="btn btn-secondary btn-xs" onclick="copyText('${id}')" title="Copy ID"><i class="fas fa-copy"></i></button>
      </div>
      <p style="font-size:11px;color:var(--text-muted);margin-top:8px">
        <i class="fas fa-info-circle" style="margin-right:4px"></i>Copy ID này vào ô "Drive File ID" khi thêm video
      </p>`
  } else if (folderM) {
    const id = folderM[1]
    res.innerHTML = `
      <div style="display:flex;align-items:center;gap:8px;margin-bottom:6px">
        <i class="fas fa-folder" style="color:var(--warning);font-size:13px"></i>
        <span style="font-size:12px;font-weight:600;color:var(--warning)">Folder ID:</span>
      </div>
      <div style="display:flex;align-items:center;gap:8px;background:var(--bg-input);border:1px solid var(--border);border-radius:var(--r-sm);padding:10px 12px">
        <code style="color:#fcd34d;font-size:13px;flex:1;word-break:break-all;font-family:monospace">${id}</code>
        <button class="btn btn-secondary btn-xs" onclick="copyText('${id}')" title="Copy ID"><i class="fas fa-copy"></i></button>
      </div>`
  } else {
    res.innerHTML = `
      <div style="display:flex;align-items:center;gap:8px">
        <i class="fas fa-times-circle" style="color:var(--danger)"></i>
        <p style="font-size:13px;color:var(--danger)">Không nhận diện được link Google Drive. Vui lòng kiểm tra lại.</p>
      </div>`
  }
  res.classList.remove('hidden')
}

async function importVideos() {
  const chapterId = document.getElementById('imp-chapter').value
  const jsonTxt = document.getElementById('imp-json').value.trim()
  const res = document.getElementById('imp-result')
  if (!chapterId) { toast('Vui lòng chọn chương đích', 'error'); return }
  if (!jsonTxt) { toast('Vui lòng nhập dữ liệu JSON', 'error'); return }
  let videos
  try { videos = JSON.parse(jsonTxt) } catch { toast('JSON không hợp lệ', 'error'); return }
  if (!Array.isArray(videos) || !videos.length) { toast('Dữ liệu phải là mảng JSON không rỗng', 'error'); return }
  res.innerHTML = `<div style="display:flex;align-items:center;gap:8px;color:var(--text-muted);font-size:13px"><div class="spinner"></div> Đang import ${videos.length} video...</div>`
  res.classList.remove('hidden')
  let ok = 0, fail = 0
  for (let i = 0; i < videos.length; i++) {
    try {
      await apiPost(`/api/chapters/${chapterId}/videos`, { ...videos[i], sort_order: i + 1 })
      ok++
    } catch { fail++ }
  }
  res.innerHTML = `<div style="padding:10px 14px;border-radius:var(--radius-sm);background:rgba(16,185,129,0.1);border:1px solid rgba(16,185,129,0.2);color:#6ee7b7;font-size:13px">
    <i class="fas fa-check-circle" style="margin-right:6px"></i>Import xong: <strong>${ok}</strong> thành công${fail?`, <strong style="color:var(--danger)">${fail}</strong> thất bại`:''}</div>`
}

// ─── Modals ────────────────────────────────────────
function openModal(html) {
  closeModal()
  const el = document.createElement('div')
  el.className = 'modal-overlay'
  el.id = 'modal'
  el.onclick = e => { if (e.target === el) closeModal() }
  el.innerHTML = `<div class="modal-box">${html}</div>`
  document.body.appendChild(el)
}
function closeModal() { document.getElementById('modal')?.remove() }

function modalCourse(id = null) {
  const c = id ? S.courses.find(x => x.id === id) : null
  const thumb = c?.thumbnail_url || ''
  openModal(`
    <div class="modal-header">
      <h3>${c ? 'Sửa khóa học' : 'Thêm khóa học mới'}</h3>
      <button class="modal-close" onclick="closeModal()"><i class="fas fa-times"></i></button>
    </div>
    <form onsubmit="saveCourse(event,${id})">
      <div class="modal-form-group">
        <label class="modal-label">Tên khóa học *</label>
        <input name="title" class="form-input-dark w-full" value="${escHtml(c?.title||'')}" required placeholder="VD: JavaScript Cơ Bản">
      </div>
      <div class="modal-form-group">
        <label class="modal-label">Mô tả</label>
        <textarea name="description" class="form-input-dark w-full" placeholder="Mô tả khóa học...">${escHtml(c?.description||'')}</textarea>
      </div>
      <div class="modal-form-group">
        <label class="modal-label">Ảnh Banner (URL)</label>
        <div style="display:flex;gap:8px;align-items:flex-start;flex-direction:column">
          <div style="display:flex;gap:8px;width:100%;align-items:center">
            <input name="thumbnail_url" id="thumb-url-inp" class="form-input-dark" style="flex:1" value="${escHtml(thumb)}"
              placeholder="https://... hoặc dán link ảnh vào đây"
              oninput="previewThumb(this.value)">
            <button type="button" class="btn btn-danger btn-xs" onclick="clearThumb()" title="Xóa ảnh">
              <i class="fas fa-trash"></i>
            </button>
          </div>
          <div id="thumb-preview" style="width:100%;display:${thumb ? 'block' : 'none'}">
            <img id="thumb-img" src="${escHtml(thumb)}" alt="Preview"
              style="width:100%;height:130px;object-fit:cover;border-radius:8px;border:1px solid var(--border)"
              onerror="this.style.display='none'">
          </div>
          <p style="font-size:11px;color:var(--text-muted)">Nhập URL ảnh (jpg, png, webp...). Để trống sử dụng màu sắc mặc định. Tỷ lệ đề xuất 16:9.</p>
        </div>
      </div>
      <div class="modal-form-group">
        <label class="modal-label">Google Drive Folder ID (tùy chọn)</label>
        <input name="drive_folder_id" class="form-input-dark w-full" value="${escHtml(c?.drive_folder_id||'')}" placeholder="Folder ID">
      </div>
      <div class="modal-form-group">
        <label class="modal-label">Thứ tự hiển thị</label>
        <input name="sort_order" type="number" min="0" class="form-input-dark w-full" value="${c?.sort_order||0}">
      </div>
      <div class="modal-footer">
        <button type="button" class="btn btn-secondary" onclick="closeModal()">Hủy</button>
        <button type="submit" class="btn btn-primary"><i class="fas fa-save"></i> ${c?'Lưu thay đổi':'Thêm mới'}</button>
      </div>
    </form>`)
}

function previewThumb(url) {
  const preview = document.getElementById('thumb-preview')
  const img = document.getElementById('thumb-img')
  if (!preview || !img) return
  if (url && url.trim()) {
    img.src = url.trim()
    img.style.display = 'block'
    preview.style.display = 'block'
  } else {
    preview.style.display = 'none'
  }
}

function clearThumb() {
  const inp = document.getElementById('thumb-url-inp')
  const preview = document.getElementById('thumb-preview')
  if (inp) inp.value = ''
  if (preview) preview.style.display = 'none'
}

async function saveCourse(e, id) {
  e.preventDefault()
  const f = e.target
  const data = {
    title: f.title.value,
    description: f.description.value,
    thumbnail_url: f.thumbnail_url.value.trim() || null,
    drive_folder_id: f.drive_folder_id.value,
    sort_order: +f.sort_order.value||0
  }
  try {
    if (id) await apiPut(`/api/courses/${id}`, data); else await apiPost('/api/courses', data)
    closeModal(); toast(id?'Đã cập nhật khóa học':'Đã thêm khóa học mới', 'success'); loadAdminCourses()
  } catch (err) { toast(err.response?.data?.error||'Lỗi lưu dữ liệu', 'error') }
}

async function deleteCourse(id) {
  if (!confirm('Xóa khóa học này? Tất cả chương và video bên trong cũng bị xóa!')) return
  try { await apiDel(`/api/courses/${id}`); toast('Đã xóa khóa học', 'success'); loadAdminCourses() }
  catch { toast('Lỗi xóa dữ liệu', 'error') }
}

function modalChapter(courseId, id = null) {
  openModal(`
    <div class="modal-header">
      <h3>${id?'Sửa chương':'Thêm chương mới'}</h3>
      <button class="modal-close" onclick="closeModal()"><i class="fas fa-times"></i></button>
    </div>
    <form onsubmit="saveChapter(event,${courseId},${id})">
      <div class="modal-form-group">
        <label class="modal-label">Tên chương *</label>
        <input name="title" class="form-input-dark w-full" required placeholder="VD: Chương 1: Giới thiệu">
      </div>
      <div class="modal-form-group">
        <label class="modal-label">Mô tả</label>
        <textarea name="description" class="form-input-dark w-full" placeholder="Mô tả chương..."></textarea>
      </div>
      <div class="modal-form-group">
        <label class="modal-label">Thứ tự</label>
        <input name="sort_order" type="number" min="0" class="form-input-dark w-full" value="0">
      </div>
      <div class="modal-footer">
        <button type="button" class="btn btn-secondary" onclick="closeModal()">Hủy</button>
        <button type="submit" class="btn btn-primary"><i class="fas fa-save"></i> Lưu</button>
      </div>
    </form>`)
}

async function saveChapter(e, courseId, id) {
  e.preventDefault()
  const f = e.target
  const data = { title: f.title.value, description: f.description.value, sort_order: +f.sort_order.value||0 }
  try {
    if (id) await apiPut(`/api/chapters/${id}`, data); else await apiPost(`/api/courses/${courseId}/chapters`, data)
    closeModal(); toast(id?'Đã cập nhật chương':'Đã thêm chương mới', 'success')
    document.getElementById(`acs-${courseId}`)?.classList.add('hidden')
    setTimeout(() => toggleAdminChapters(courseId), 100)
  } catch { toast('Lỗi lưu dữ liệu', 'error') }
}

async function deleteChapter(id, courseId) {
  if (!confirm('Xóa chương này? Tất cả video bên trong cũng bị xóa!')) return
  try {
    await apiDel(`/api/chapters/${id}`); toast('Đã xóa chương', 'success')
    document.getElementById(`acs-${courseId}`)?.classList.add('hidden')
    setTimeout(() => toggleAdminChapters(courseId), 100)
  } catch { toast('Lỗi xóa dữ liệu', 'error') }
}

function modalVideo(chapterId, id = null, existing = null) {
  const ytVal    = existing?.youtube_id    || ''
  const driveVal = existing?.drive_file_id || ''
  openModal(`
    <div class="modal-header">
      <h3>${id?'Sửa video':'Thêm video mới'}</h3>
      <button class="modal-close" onclick="closeModal()"><i class="fas fa-times"></i></button>
    </div>
    <form onsubmit="saveVideo(event,${chapterId},${id||'null'})">
      <div class="modal-form-group">
        <label class="modal-label">Tên bài học *</label>
        <input name="title" class="form-input-dark w-full" required placeholder="VD: Bài 1: Giới thiệu"
          value="${escHtml(existing?.title||'')}">
      </div>

      <!-- ── Google Drive (tùy chọn) ── -->
      <div class="modal-form-group">
        <label class="modal-label">
          <i class="fab fa-google-drive" style="color:#4285f4;margin-right:5px"></i>
          Google Drive File ID hoặc Link
          <span style="font-size:11px;color:var(--text-muted);font-weight:400;margin-left:6px">(không bắt buộc)</span>
        </label>
        <div style="display:flex;gap:8px">
          <input name="drive_file_id" class="form-input-dark" style="flex:1"
            placeholder="Paste link Drive hoặc File ID" oninput="autoExtract(this)"
            value="${escHtml(driveVal)}">
          <button type="button" class="btn btn-secondary btn-sm" onclick="previewDrive()" title="Xem thử Drive">
            <i class="fas fa-eye"></i>
          </button>
        </div>
        <p style="font-size:11px;color:var(--text-muted);margin-top:4px">
          Hỗ trợ paste link đầy đủ — tự động lấy File ID
        </p>
      </div>

      <!-- ── YouTube (tùy chọn) ── -->
      <div class="modal-form-group">
        <label class="modal-label">
          <i class="fab fa-youtube" style="color:#ff0000;margin-right:5px"></i>
          YouTube Link hoặc Video ID
          <span style="font-size:11px;color:var(--text-muted);font-weight:400;margin-left:6px">(không bắt buộc)</span>
        </label>
        <div style="display:flex;gap:8px">
          <input name="youtube_id" class="form-input-dark" style="flex:1" id="yt-inp"
            placeholder="https://youtu.be/... hoặc ID 11 ký tự" oninput="autoExtractYt(this)"
            value="${escHtml(ytVal)}">
          <button type="button" class="btn btn-secondary btn-sm" onclick="previewYoutube()" title="Xem thử YouTube">
            <i class="fab fa-youtube"></i>
          </button>
        </div>
        <p style="font-size:11px;color:var(--text-muted);margin-top:4px">
          Hỗ trợ: youtu.be/ID · watch?v=ID · Shorts · Live · ID 11 ký tự thuần
        </p>
      </div>

      <!-- Lưu ý nguồn video -->
      <div style="background:rgba(99,102,241,.12);border:1px solid rgba(99,102,241,.3);border-radius:6px;padding:10px 12px;margin-bottom:14px;font-size:12px;color:var(--text-muted);line-height:1.6">
        <b style="color:var(--accent)">Quy tắc phát:</b><br>
        • Chỉ Drive → phát Drive (stream + preview fallback)<br>
        • Chỉ YouTube → phát YouTube ngay<br>
        • Cả hai → Drive ưu tiên, YouTube tự động backup khi Drive lỗi<br>
        • Phải có <b>ít nhất một</b> trong hai nguồn
      </div>

      <!-- Preview area -->
      <div id="video-preview" class="hidden"
        style="margin-bottom:14px;border-radius:var(--radius-sm);overflow:hidden;position:relative;padding-top:30%">
        <iframe id="preview-frame" src=""
          style="position:absolute;inset:0;width:100%;height:100%;border:none"
          allow="autoplay; fullscreen"></iframe>
        <button onclick="document.getElementById('video-preview').classList.add('hidden');document.getElementById('preview-frame').src=''"
          style="position:absolute;top:6px;right:6px;background:rgba(0,0,0,.6);color:#fff;border:none;border-radius:4px;padding:3px 8px;cursor:pointer;font-size:11px;z-index:5">
          ✕ Đóng
        </button>
      </div>

      <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">
        <div class="modal-form-group">
          <label class="modal-label">Thời lượng</label>
          <input name="duration" class="form-input-dark w-full" placeholder="15:30"
            value="${escHtml(existing?.duration||'')}">
        </div>
        <div class="modal-form-group">
          <label class="modal-label">Thứ tự</label>
          <input name="sort_order" type="number" min="0" class="form-input-dark w-full"
            value="${existing?.sort_order ?? 0}">
        </div>
      </div>
      <div class="modal-form-group">
        <label class="modal-label">Mô tả</label>
        <textarea name="description" class="form-input-dark w-full" rows="2"
          placeholder="Mô tả bài học...">${escHtml(existing?.description||'')}</textarea>
      </div>
      <div class="modal-footer">
        <button type="button" class="btn btn-secondary" onclick="closeModal()">Hủy</button>
        <button type="submit" class="btn btn-primary"><i class="fas fa-save"></i> Lưu</button>
      </div>
    </form>`)
}
// Auto-extract Google Drive File ID khi paste link
function autoExtract(inp) {
  const v = inp.value.trim()
  const m = v.match(/\/file\/d\/([a-zA-Z0-9_-]+)/) || v.match(/[?&]id=([a-zA-Z0-9_-]+)/)
  if (m && m[1].length > 10) inp.value = m[1]
}

// Auto-extract YouTube Video ID khi paste link
function autoExtractYt(inp) {
  const v = inp.value.trim()
  // Chỉ tự động rút nếu là link đầy đủ (có http)
  if (!v.startsWith('http')) return
  const patterns = [
    /youtu\.be\/([a-zA-Z0-9_-]{11})/,
    /youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/)([a-zA-Z0-9_-]{11})/,
    /youtube\.com\/v\/([a-zA-Z0-9_-]{11})/
  ]
  for (const p of patterns) {
    const m = v.match(p)
    if (m) { inp.value = m[1]; return }
  }
}

// Preview Drive (admin only)
function previewDrive() {
  const fileId = document.querySelector('#modal [name="drive_file_id"]')?.value?.trim()
  if (!fileId) { toast('Nhập File ID hoặc link Drive trước', 'error'); return }
  const m = fileId.match(/\/file\/d\/([a-zA-Z0-9_-]+)/) || fileId.match(/[?&]id=([a-zA-Z0-9_-]+)/)
  const id = m ? m[1] : fileId
  if (id.length < 10) { toast('Drive File ID không hợp lệ', 'error'); return }
  const preview = document.getElementById('video-preview')
  const frame   = document.getElementById('preview-frame')
  if (frame) frame.src = `https://drive.google.com/file/d/${id}/preview?rm=minimal`
  if (preview) preview.classList.remove('hidden')
}

// Preview YouTube (admin only — dùng trực tiếp ID để kiểm tra link)
function previewYoutube() {
  const raw = document.querySelector('#modal [name="youtube_id"]')?.value?.trim()
  if (!raw) { toast('Nhập YouTube link hoặc Video ID trước', 'error'); return }
  // Extract ID
  let ytId = raw
  const patterns = [
    /youtu\.be\/([a-zA-Z0-9_-]{11})/,
    /youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/)([a-zA-Z0-9_-]{11})/
  ]
  for (const p of patterns) {
    const m = raw.match(p)
    if (m) { ytId = m[1]; break }
  }
  if (!/^[a-zA-Z0-9_-]{11}$/.test(ytId)) { toast('YouTube Video ID không hợp lệ (cần 11 ký tự)', 'error'); return }
  const preview = document.getElementById('video-preview')
  const frame   = document.getElementById('preview-frame')
  // Admin preview — dùng embed trực tiếp để kiểm tra (chỉ trong modal admin)
  if (frame) frame.src = `https://www.youtube-nocookie.com/embed/${ytId}?autoplay=1&rel=0&modestbranding=1`
  if (preview) preview.classList.remove('hidden')
}

async function saveVideo(e, chapterId, id) {
  e.preventDefault()
  const f = e.target
  const driveId = f.drive_file_id?.value?.trim() || null
  const ytRaw   = f.youtube_id?.value?.trim()   || null
  // Client-side validation: cần ít nhất 1 nguồn
  if (!driveId && !ytRaw) {
    toast('Cần nhập ít nhất Google Drive ID hoặc YouTube link', 'error')
    return
  }
  const data = {
    title:         f.title.value,
    drive_file_id: driveId,
    youtube_id:    ytRaw,
    duration:      f.duration.value || null,
    description:   f.description.value || null,
    sort_order:    +f.sort_order.value || 0
  }
  try {
    if (id && id !== 'null') await apiPut(`/api/videos/${id}`, data)
    else                     await apiPost(`/api/chapters/${chapterId}/videos`, data)
    closeModal()
    toast(id && id !== 'null' ? 'Đã cập nhật video' : 'Đã thêm video mới', 'success')
    const avl = document.getElementById(`avl-${chapterId}`)
    if (avl && !avl.classList.contains('hidden')) { avl.classList.add('hidden'); setTimeout(()=>toggleAdminVideos(chapterId),100) }
  } catch (err) { toast(err.response?.data?.error || err.message || 'Lỗi lưu dữ liệu', 'error') }
}

async function deleteVideo(id, chapterId) {
  if (!confirm('Xóa video này?')) return
  try {
    await apiDel(`/api/videos/${id}`); toast('Đã xóa video', 'success')
    const avl = document.getElementById(`avl-${chapterId}`)
    if (avl && !avl.classList.contains('hidden')) { avl.classList.add('hidden'); setTimeout(()=>toggleAdminVideos(chapterId),100) }
  } catch { toast('Lỗi xóa dữ liệu', 'error') }
}

function modalUser() {
  openModal(`
    <div class="modal-header">
      <h3>Thêm người dùng</h3>
      <button class="modal-close" onclick="closeModal()"><i class="fas fa-times"></i></button>
    </div>
    <form onsubmit="saveUser(event)">
      <div class="modal-form-group">
        <label class="modal-label">Tên đăng nhập *</label>
        <input name="username" class="form-input-dark w-full" required placeholder="username" autocomplete="off">
      </div>
      <div class="modal-form-group">
        <label class="modal-label">Mật khẩu * (tối thiểu 6 ký tự)</label>
        <input name="password" type="password" class="form-input-dark w-full" required placeholder="••••••••" autocomplete="new-password">
      </div>
      <div class="modal-form-group">
        <label class="modal-label">Vai trò</label>
        <select name="role" class="form-input-dark w-full">
          <option value="viewer">👤 Viewer — Chỉ xem</option>
          <option value="admin">👑 Admin — Quản trị</option>
        </select>
      </div>
      <div class="modal-footer">
        <button type="button" class="btn btn-secondary" onclick="closeModal()">Hủy</button>
        <button type="submit" class="btn btn-primary"><i class="fas fa-user-plus"></i> Tạo tài khoản</button>
      </div>
    </form>`)
}

async function saveUser(e) {
  e.preventDefault()
  const f = e.target
  try {
    await apiPost('/api/users', { username: f.username.value, password: f.password.value, role: f.role.value })
    closeModal(); toast('Đã tạo tài khoản mới', 'success'); loadAdminUsers()
  } catch (err) { toast(err.response?.data?.error||'Lỗi tạo tài khoản', 'error') }
}

async function deleteUser(id) {
  if (!confirm('Xóa người dùng này?')) return
  try { await apiDel(`/api/users/${id}`); toast('Đã xóa người dùng', 'success'); loadAdminUsers() }
  catch { toast('Lỗi xóa người dùng', 'error') }
}

function modalChangePwd(userId) {
  openModal(`
    <div class="modal-header">
      <h3>Đổi mật khẩu</h3>
      <button class="modal-close" onclick="closeModal()"><i class="fas fa-times"></i></button>
    </div>
    <form onsubmit="changePwd(event,${userId})">
      <div class="modal-form-group">
        <label class="modal-label">Mật khẩu mới * (tối thiểu 6 ký tự)</label>
        <input name="password" type="password" class="form-input-dark w-full" required placeholder="••••••••" autocomplete="new-password">
      </div>
      <div class="modal-footer">
        <button type="button" class="btn btn-secondary" onclick="closeModal()">Hủy</button>
        <button type="submit" class="btn btn-primary"><i class="fas fa-key"></i> Đổi mật khẩu</button>
      </div>
    </form>`)
}

async function changePwd(e, userId) {
  e.preventDefault()
  try {
    await apiPut(`/api/users/${userId}/password`, { password: e.target.password.value })
    closeModal(); toast('Đã đổi mật khẩu thành công', 'success')
  } catch (err) { toast(err.response?.data?.error||'Lỗi đổi mật khẩu', 'error') }
}

// ─── Sidebar mobile ────────────────────────────────
function openSidebar() {
  document.getElementById('sidebar')?.classList.add('open')
  const ov = document.getElementById('sidebar-overlay')
  if (ov) { ov.classList.add('visible'); ov.style.display = 'block' }
  const closeBtn = document.getElementById('sidebar-close-btn')
  if (closeBtn) closeBtn.style.display = 'flex'
}
function closeSidebar() {
  document.getElementById('sidebar')?.classList.remove('open')
  const ov = document.getElementById('sidebar-overlay')
  if (ov) { ov.classList.remove('visible'); ov.style.display = 'none' }
}

// ─── Utilities ──────────────────────────────────────
function toast(msg, type = 'info') {
  const tc = document.getElementById('toast-container')
  if (!tc) return
  const icons = { success: 'fa-check-circle', error: 'fa-exclamation-circle', info: 'fa-info-circle' }
  const t = document.createElement('div')
  t.className = `toast toast-${type}`
  t.innerHTML = `<i class="fas ${icons[type]}"></i><span>${msg}</span>`
  tc.appendChild(t)
  setTimeout(() => { t.style.opacity='0'; t.style.transition='opacity 0.3s'; setTimeout(()=>t.remove(),300) }, 3000)
}

function copyText(text) {
  navigator.clipboard.writeText(text).then(() => toast('Đã copy!', 'success'))
}

function escHtml(str) {
  return String(str).replace(/`/g, '\\`').replace(/\$/g, '\\$')
}

// ─── courseColor: trả về [gradient-start, gradient-end] theo course id ──
function courseColor(id) {
  const palettes = [
    ['#2563eb','#6366f1'],
    ['#7c3aed','#a78bfa'],
    ['#db2777','#f472b6'],
    ['#d97706','#fbbf24'],
    ['#059669','#34d399'],
    ['#0891b2','#67e8f9'],
    ['#dc2626','#f87171'],
    ['#ea580c','#fb923c'],
  ]
  return palettes[(id || 0) % palettes.length]
}

// ─── Start ──────────────────────────────────────────
init()
