// ═══════════════════════════════════════════════════════
//  EduDrive - Video Learning Manager
//  Frontend SPA with vanilla JS
// ═══════════════════════════════════════════════════════

const API = axios.create({ baseURL: '/' })
API.defaults.withCredentials = true

// ─── State ────────────────────────────────────────────
const state = {
  user: null,
  courses: [],
  currentCourse: null,
  chapters: [],
  currentChapter: null,
  videos: [],
  currentVideo: null,
  view: 'login', // login | home | watch | admin
  sidebarOpen: false,
  loading: false,
}

// ─── Router ───────────────────────────────────────────
function getRoute() {
  const path = window.location.pathname
  if (path === '/login') return 'login'
  if (path.startsWith('/watch')) return 'watch'
  if (path.startsWith('/admin')) return 'admin'
  return 'home'
}

function navigate(path) {
  window.history.pushState({}, '', path)
  render()
}

window.addEventListener('popstate', () => render())

// ─── Auth ─────────────────────────────────────────────
async function checkAuth() {
  try {
    const token = localStorage.getItem('token')
    if (!token) return null
    const res = await API.get('/api/auth/me', {
      headers: { Authorization: `Bearer ${token}` }
    })
    return res.data
  } catch {
    localStorage.removeItem('token')
    return null
  }
}

async function login(username, password) {
  const res = await API.post('/api/auth/login', { username, password })
  if (res.data.token) localStorage.setItem('token', res.data.token)
  return res.data
}

async function logout() {
  await API.post('/api/auth/logout').catch(() => {})
  localStorage.removeItem('token')
  state.user = null
  navigate('/login')
}

// ─── API Helpers ──────────────────────────────────────
function authHeader() {
  const token = localStorage.getItem('token')
  return token ? { Authorization: `Bearer ${token}` } : {}
}

async function apiGet(url) {
  const res = await API.get(url, { headers: authHeader() })
  return res.data
}

async function apiPost(url, data) {
  const res = await API.post(url, data, { headers: authHeader() })
  return res.data
}

async function apiPut(url, data) {
  const res = await API.put(url, data, { headers: authHeader() })
  return res.data
}

async function apiDelete(url) {
  const res = await API.delete(url, { headers: authHeader() })
  return res.data
}

// ─── Data Loaders ─────────────────────────────────────
async function loadCourses() {
  state.courses = await apiGet('/api/courses')
}

async function loadChapters(courseId) {
  state.chapters = await apiGet(`/api/courses/${courseId}/chapters`)
}

async function loadVideos(chapterId) {
  state.videos = await apiGet(`/api/chapters/${chapterId}/videos`)
}

// ─── Render Engine ────────────────────────────────────
function render() {
  const route = getRoute()
  const app = document.getElementById('app')

  if (!state.user && route !== 'login') {
    renderLogin()
    return
  }

  if (route === 'login') { renderLogin(); return }
  if (route === 'watch') { renderWatchPage(); return }
  if (route === 'admin') { renderAdminPage(); return }
  renderHomePage()
}

// ─── LOGIN PAGE ───────────────────────────────────────
function renderLogin() {
  document.getElementById('app').innerHTML = `
  <div class="min-h-screen flex items-center justify-center p-4" style="background: linear-gradient(135deg, #0f172a 0%, #1e1b4b 50%, #0f172a 100%);">
    <div class="w-full max-w-md">
      <div class="text-center mb-8">
        <div class="inline-flex items-center justify-center w-20 h-20 rounded-2xl mb-4" style="background: linear-gradient(135deg, #6366f1, #8b5cf6);">
          <i class="fas fa-play-circle text-4xl text-white"></i>
        </div>
        <h1 class="text-3xl font-bold text-white">EduDrive</h1>
        <p class="text-slate-400 mt-2">Nền tảng học tập từ Google Drive</p>
      </div>
      <div class="glass rounded-2xl p-8">
        <h2 class="text-xl font-semibold text-white mb-6">Đăng nhập</h2>
        <div id="login-error" class="hidden mb-4 p-3 rounded-lg bg-red-500/20 border border-red-500/50 text-red-300 text-sm"></div>
        <form id="login-form" class="space-y-4">
          <div>
            <label class="block text-sm text-slate-400 mb-2">Tên đăng nhập</label>
            <div class="relative">
              <i class="fas fa-user absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"></i>
              <input type="text" id="login-username" placeholder="username" required
                class="w-full pl-10 pr-4 py-3 rounded-xl bg-slate-800 border border-slate-700 text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500 transition">
            </div>
          </div>
          <div>
            <label class="block text-sm text-slate-400 mb-2">Mật khẩu</label>
            <div class="relative">
              <i class="fas fa-lock absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"></i>
              <input type="password" id="login-password" placeholder="••••••••" required
                class="w-full pl-10 pr-4 py-3 rounded-xl bg-slate-800 border border-slate-700 text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500 transition">
              <button type="button" onclick="togglePassword()" class="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white">
                <i class="fas fa-eye" id="pwd-eye"></i>
              </button>
            </div>
          </div>
          <button type="submit" id="login-btn"
            class="w-full py-3 rounded-xl text-white font-semibold btn-primary transition flex items-center justify-center gap-2">
            <i class="fas fa-sign-in-alt"></i> Đăng nhập
          </button>
        </form>
        <p class="text-center text-slate-500 text-xs mt-6">© 2024 EduDrive. Powered by Google Drive.</p>
      </div>
    </div>
  </div>`

  document.getElementById('login-form').addEventListener('submit', async (e) => {
    e.preventDefault()
    const btn = document.getElementById('login-btn')
    const errEl = document.getElementById('login-error')
    btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Đang đăng nhập...'
    btn.disabled = true
    errEl.classList.add('hidden')
    try {
      const data = await login(
        document.getElementById('login-username').value,
        document.getElementById('login-password').value
      )
      state.user = data.user
      navigate('/')
    } catch (err) {
      errEl.textContent = err.response?.data?.error || 'Sai tên đăng nhập hoặc mật khẩu'
      errEl.classList.remove('hidden')
      btn.innerHTML = '<i class="fas fa-sign-in-alt"></i> Đăng nhập'
      btn.disabled = false
    }
  })
}

function togglePassword() {
  const inp = document.getElementById('login-password')
  const eye = document.getElementById('pwd-eye')
  if (inp.type === 'password') { inp.type = 'text'; eye.className = 'fas fa-eye-slash' }
  else { inp.type = 'password'; eye.className = 'fas fa-eye' }
}

// ─── HOME PAGE ────────────────────────────────────────
function renderHomePage() {
  document.getElementById('app').innerHTML = `
  <div class="flex h-screen overflow-hidden">
    ${renderSidebar()}
    <div class="flex-1 flex flex-col overflow-hidden main-content">
      ${renderTopbar()}
      <main class="flex-1 overflow-y-auto p-6" id="main-content">
        <div class="text-center py-20 text-slate-500">
          <i class="fas fa-graduation-cap text-6xl mb-4 opacity-30"></i>
          <p class="text-lg">Chọn khóa học từ menu bên trái</p>
        </div>
      </main>
    </div>
  </div>`
  loadAndRenderCoursesList()
}

function renderSidebar() {
  return `
  <aside class="sidebar bg-slate-900 border-r border-slate-800 flex flex-col" id="sidebar">
    <div class="p-4 border-b border-slate-800">
      <div class="flex items-center gap-3">
        <div class="w-10 h-10 rounded-xl flex items-center justify-center" style="background: linear-gradient(135deg, #6366f1, #8b5cf6);">
          <i class="fas fa-play text-white text-sm"></i>
        </div>
        <div>
          <h1 class="font-bold text-white text-lg leading-tight">EduDrive</h1>
          <p class="text-xs text-slate-500">Video Learning</p>
        </div>
        <button onclick="closeSidebar()" class="ml-auto md:hidden text-slate-400 hover:text-white">
          <i class="fas fa-times"></i>
        </button>
      </div>
    </div>
    <div class="p-3 border-b border-slate-800">
      <div class="flex items-center gap-2 px-3 py-2 rounded-lg bg-slate-800">
        <i class="fas fa-search text-slate-400 text-sm"></i>
        <input type="text" placeholder="Tìm kiếm..." id="search-input"
          class="bg-transparent text-white text-sm outline-none flex-1 placeholder-slate-500"
          oninput="filterCourses(this.value)">
      </div>
    </div>
    <div class="flex-1 overflow-y-auto py-2" id="courses-sidebar">
      <div class="px-4 py-3 text-center text-slate-500 text-sm">
        <i class="fas fa-spinner fa-spin mr-2"></i>Đang tải...
      </div>
    </div>
    <div class="p-4 border-t border-slate-800">
      <div class="flex items-center gap-3 px-3 py-2 rounded-lg bg-slate-800">
        <div class="w-8 h-8 rounded-full flex items-center justify-center text-sm font-bold" style="background: linear-gradient(135deg, #6366f1, #8b5cf6);">
          ${state.user?.username?.[0]?.toUpperCase() || 'U'}
        </div>
        <div class="flex-1 min-w-0">
          <p class="text-white text-sm font-medium truncate">${state.user?.username || ''}</p>
          <p class="text-xs text-slate-500">${state.user?.role === 'admin' ? '👑 Admin' : '👤 Viewer'}</p>
        </div>
        <div class="flex gap-1">
          ${state.user?.role === 'admin' ? `<button onclick="navigate('/admin')" title="Quản trị" class="text-slate-400 hover:text-indigo-400 transition p-1"><i class="fas fa-cog"></i></button>` : ''}
          <button onclick="logout()" title="Đăng xuất" class="text-slate-400 hover:text-red-400 transition p-1"><i class="fas fa-sign-out-alt"></i></button>
        </div>
      </div>
    </div>
  </aside>`
}

function renderTopbar() {
  return `
  <header class="bg-slate-900 border-b border-slate-800 px-4 py-3 flex items-center gap-4">
    <button onclick="toggleSidebar()" class="md:hidden text-slate-400 hover:text-white">
      <i class="fas fa-bars text-xl"></i>
    </button>
    <div id="breadcrumb" class="flex items-center gap-2 text-sm text-slate-400 flex-1 min-w-0">
      <span class="text-white font-medium">Khóa học</span>
    </div>
    <div class="flex items-center gap-2">
      ${state.user?.role === 'admin' ? `
      <button onclick="navigate('/admin')" class="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-indigo-500/20 text-indigo-300 hover:bg-indigo-500/30 transition text-sm">
        <i class="fas fa-cog"></i><span class="hidden sm:inline">Quản trị</span>
      </button>` : ''}
      <button onclick="logout()" class="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-slate-800 text-slate-400 hover:text-red-400 transition text-sm">
        <i class="fas fa-sign-out-alt"></i><span class="hidden sm:inline">Thoát</span>
      </button>
    </div>
  </header>`
}

async function loadAndRenderCoursesList() {
  try {
    await loadCourses()
    renderCoursesList(state.courses)
  } catch (err) {
    document.getElementById('courses-sidebar').innerHTML = `
      <div class="px-4 py-3 text-red-400 text-sm">
        <i class="fas fa-exclamation-triangle mr-2"></i>Lỗi tải dữ liệu
      </div>`
  }
}

let allCourses = []
function renderCoursesList(courses) {
  allCourses = courses
  const container = document.getElementById('courses-sidebar')
  if (!courses.length) {
    container.innerHTML = `<div class="px-4 py-8 text-center text-slate-500 text-sm"><i class="fas fa-folder-open text-2xl mb-2 block opacity-30"></i>Chưa có khóa học</div>`
    return
  }
  container.innerHTML = courses.map((c, i) => `
    <div class="course-item cursor-pointer transition rounded-lg mx-2 mb-1" data-id="${c.id}" onclick="selectCourse(${c.id}, this)">
      <div class="flex items-center gap-3 px-3 py-2.5">
        <div class="w-8 h-8 rounded-lg flex items-center justify-center text-xs font-bold flex-shrink-0" style="background: ${getCourseColor(i)}20; color: ${getCourseColor(i)};">
          ${i+1}
        </div>
        <div class="flex-1 min-w-0">
          <p class="text-white text-sm font-medium truncate">${c.title}</p>
          <p class="text-xs text-slate-500">${c.video_count || 0} video · ${c.chapter_count || 0} chương</p>
        </div>
        <i class="fas fa-chevron-right text-slate-600 text-xs flex-shrink-0"></i>
      </div>
      <div class="chapters-container hidden" id="chapters-${c.id}"></div>
    </div>`).join('')
}

function filterCourses(q) {
  if (!q.trim()) { renderCoursesList(allCourses); return }
  const filtered = allCourses.filter(c => c.title.toLowerCase().includes(q.toLowerCase()))
  renderCoursesList(filtered)
}

function getCourseColor(i) {
  const colors = ['#6366f1', '#8b5cf6', '#ec4899', '#f59e0b', '#10b981', '#3b82f6', '#ef4444']
  return colors[i % colors.length]
}

async function selectCourse(courseId, el) {
  // Toggle
  const wasActive = el.classList.contains('active')
  document.querySelectorAll('.course-item').forEach(e => {
    e.classList.remove('active')
    e.querySelector('.chapters-container')?.classList.add('hidden')
    const icon = e.querySelector('.fa-chevron-right') || e.querySelector('.fa-chevron-down')
    if (icon) { icon.className = 'fas fa-chevron-right text-slate-600 text-xs flex-shrink-0' }
  })
  if (wasActive) {
    state.currentCourse = null
    showCourseOverview()
    return
  }
  el.classList.add('active')
  const icon = el.querySelector('.fas.fa-chevron-right') || el.querySelector('.fas.fa-chevron-down')
  if (icon) icon.className = 'fas fa-chevron-down text-indigo-400 text-xs flex-shrink-0'
  state.currentCourse = state.courses.find(c => c.id === courseId)
  const chaptersEl = document.getElementById(`chapters-${courseId}`)
  chaptersEl.innerHTML = `<div class="py-2 px-3 text-xs text-slate-500"><i class="fas fa-spinner fa-spin mr-1"></i>Đang tải...</div>`
  chaptersEl.classList.remove('hidden')
  try {
    await loadChapters(courseId)
    renderChaptersList(chaptersEl, state.chapters)
    showCourseOverview()
  } catch (err) {
    chaptersEl.innerHTML = `<div class="py-2 px-3 text-xs text-red-400">Lỗi tải dữ liệu</div>`
  }
}

function renderChaptersList(container, chapters) {
  if (!chapters.length) {
    container.innerHTML = `<div class="py-2 px-3 text-xs text-slate-500 ml-4">Chưa có chương</div>`
    return
  }
  container.innerHTML = chapters.map((ch, i) => `
    <div class="chapter-item cursor-pointer transition rounded-lg mx-2 mb-0.5 ml-4" data-id="${ch.id}" onclick="selectChapter(${ch.id}, this, event)">
      <div class="flex items-center gap-2 px-3 py-2">
        <i class="fas fa-folder text-yellow-500 text-xs flex-shrink-0"></i>
        <div class="flex-1 min-w-0">
          <p class="text-slate-300 text-xs font-medium truncate">${ch.title}</p>
          <p class="text-xs text-slate-500">${ch.video_count || 0} video</p>
        </div>
      </div>
    </div>`).join('')
}

async function selectChapter(chapterId, el, event) {
  event.stopPropagation()
  document.querySelectorAll('.chapter-item').forEach(e => e.classList.remove('active'))
  el.classList.add('active')
  state.currentChapter = state.chapters.find(c => c.id === chapterId)
  try {
    await loadVideos(chapterId)
    renderVideosList()
  } catch (err) {
    console.error(err)
  }
}

function showCourseOverview() {
  const course = state.currentCourse
  if (!course) return
  document.getElementById('main-content').innerHTML = `
  <div class="fade-in max-w-4xl mx-auto">
    <div class="glass rounded-2xl p-6 mb-6">
      <div class="flex items-start gap-4">
        <div class="w-16 h-16 rounded-2xl flex items-center justify-center text-2xl flex-shrink-0" style="background: linear-gradient(135deg, #6366f130, #8b5cf620);">
          🎓
        </div>
        <div class="flex-1">
          <h2 class="text-2xl font-bold text-white mb-2">${course.title}</h2>
          <p class="text-slate-400">${course.description || 'Không có mô tả'}</p>
          <div class="flex gap-4 mt-3">
            <span class="tag px-3 py-1 rounded-full text-xs"><i class="fas fa-list mr-1"></i>${course.chapter_count || 0} chương</span>
            <span class="tag px-3 py-1 rounded-full text-xs"><i class="fas fa-play mr-1"></i>${course.video_count || 0} video</span>
          </div>
        </div>
      </div>
    </div>
    <p class="text-slate-500 text-sm text-center py-8"><i class="fas fa-hand-pointer mr-2"></i>Chọn một chương từ sidebar để xem danh sách video</p>
  </div>`
}

function renderVideosList() {
  const chapter = state.currentChapter
  const videos = state.videos
  document.getElementById('main-content').innerHTML = `
  <div class="fade-in max-w-4xl mx-auto">
    <div class="mb-6">
      <div class="flex items-center gap-3 mb-1">
        <button onclick="showCourseOverview()" class="text-slate-400 hover:text-white transition">
          <i class="fas fa-arrow-left"></i>
        </button>
        <h2 class="text-xl font-bold text-white">${chapter?.title || ''}</h2>
      </div>
      <p class="text-slate-500 text-sm ml-8">${videos.length} video trong chương này</p>
    </div>
    ${videos.length === 0 ? `
      <div class="text-center py-16 text-slate-500">
        <i class="fas fa-video-slash text-4xl mb-3 opacity-30"></i>
        <p>Chưa có video trong chương này</p>
      </div>` : `
    <div class="space-y-3" id="video-list">
      ${videos.map((v, i) => `
        <div class="video-card glass rounded-xl p-4 cursor-pointer transition flex items-center gap-4" 
             onclick="watchVideo(${v.id}, '${v.drive_file_id}', \`${v.title}\`, ${v.chapter_id})">
          <div class="w-12 h-12 rounded-xl flex items-center justify-center flex-shrink-0 relative" 
               style="background: linear-gradient(135deg, #6366f140, #8b5cf620);">
            ${v.watched ? '<i class="fas fa-check-circle text-green-400 text-xl"></i>' : '<i class="fas fa-play-circle text-indigo-400 text-xl"></i>'}
          </div>
          <div class="flex-1 min-w-0">
            <h3 class="text-white font-medium truncate">${v.title}</h3>
            <div class="flex items-center gap-3 mt-1">
              ${v.duration ? `<span class="text-xs text-slate-500"><i class="fas fa-clock mr-1"></i>${v.duration}</span>` : ''}
              ${v.watched ? '<span class="text-xs text-green-500"><i class="fas fa-check mr-1"></i>Đã xem</span>' : '<span class="text-xs text-slate-500">Chưa xem</span>'}
            </div>
          </div>
          <div class="flex-shrink-0">
            <div class="w-10 h-10 rounded-full flex items-center justify-center bg-indigo-500/20 text-indigo-400 hover:bg-indigo-500/30 transition">
              <i class="fas fa-play text-sm ml-0.5"></i>
            </div>
          </div>
        </div>`).join('')}
    </div>`}
  </div>`
}

function watchVideo(videoId, driveFileId, title, chapterId) {
  state.currentVideo = { id: videoId, drive_file_id: driveFileId, title, chapter_id: chapterId }
  navigate(`/watch/${videoId}`)
}

// ─── WATCH PAGE ───────────────────────────────────────
async function renderWatchPage() {
  const v = state.currentVideo
  if (!v) { navigate('/'); return }

  document.getElementById('app').innerHTML = `
  <div class="min-h-screen flex flex-col bg-slate-950">
    <header class="bg-slate-900 border-b border-slate-800 px-4 py-3 flex items-center gap-4">
      <button onclick="navigate('/')" class="text-slate-400 hover:text-white transition flex items-center gap-2">
        <i class="fas fa-arrow-left"></i><span class="hidden sm:inline text-sm">Quay lại</span>
      </button>
      <h1 class="text-white font-medium flex-1 truncate text-sm sm:text-base">${v.title}</h1>
      <button onclick="logout()" class="text-slate-400 hover:text-red-400 transition text-sm">
        <i class="fas fa-sign-out-alt"></i>
      </button>
    </header>
    <div class="flex flex-col lg:flex-row flex-1 overflow-hidden">
      <div class="flex-1 flex flex-col bg-black">
        <div class="relative w-full" style="padding-top: 56.25%;">
          <iframe 
            src="https://drive.google.com/file/d/${v.drive_file_id}/preview"
            class="absolute inset-0 w-full h-full"
            allow="autoplay"
            allowfullscreen>
          </iframe>
        </div>
        <div class="p-4 bg-slate-900 flex-1">
          <h2 class="text-white text-lg font-semibold mb-2">${v.title}</h2>
          <div class="flex items-center gap-3">
            <button onclick="markWatched(${v.id})" id="watched-btn"
              class="flex items-center gap-2 px-4 py-2 rounded-lg bg-slate-800 text-slate-400 hover:text-green-400 hover:bg-green-500/10 transition text-sm">
              <i class="fas fa-check-circle"></i><span>Đánh dấu đã xem</span>
            </button>
            <a href="https://drive.google.com/file/d/${v.drive_file_id}/view" target="_blank"
              class="flex items-center gap-2 px-4 py-2 rounded-lg bg-slate-800 text-slate-400 hover:text-indigo-400 hover:bg-indigo-500/10 transition text-sm">
              <i class="fas fa-external-link-alt"></i><span>Mở trên Drive</span>
            </a>
          </div>
        </div>
      </div>
      <div class="lg:w-80 bg-slate-900 border-l border-slate-800 overflow-y-auto" id="playlist-panel">
        <div class="p-4 border-b border-slate-800">
          <h3 class="text-white font-medium">Danh sách video</h3>
        </div>
        <div class="p-3" id="playlist-items">
          <div class="text-slate-500 text-sm text-center py-4"><i class="fas fa-spinner fa-spin mr-2"></i>Đang tải...</div>
        </div>
      </div>
    </div>
  </div>`

  // Load playlist
  if (v.chapter_id) {
    try {
      const videos = await apiGet(`/api/chapters/${v.chapter_id}/videos`)
      document.getElementById('playlist-items').innerHTML = videos.map(vid => `
        <div class="flex items-center gap-3 p-2 rounded-lg cursor-pointer transition ${vid.id === v.id ? 'bg-indigo-500/20 border border-indigo-500/30' : 'hover:bg-slate-800'}"
             onclick="switchVideo(${vid.id}, '${vid.drive_file_id}', \`${vid.title}\`, ${vid.chapter_id})">
          <div class="w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0 ${vid.id === v.id ? 'bg-indigo-500' : 'bg-slate-700'}">
            ${vid.id === v.id ? '<i class="fas fa-play text-white text-xs"></i>' : (vid.watched ? '<i class="fas fa-check text-green-400 text-xs"></i>' : '<i class="fas fa-play text-slate-400 text-xs"></i>')}
          </div>
          <div class="flex-1 min-w-0">
            <p class="text-sm ${vid.id === v.id ? 'text-white font-medium' : 'text-slate-300'} truncate">${vid.title}</p>
            ${vid.duration ? `<p class="text-xs text-slate-500">${vid.duration}</p>` : ''}
          </div>
        </div>`).join('')
    } catch (err) { console.error(err) }
  }
}

function switchVideo(id, driveId, title, chapterId) {
  state.currentVideo = { id, drive_file_id: driveId, title, chapter_id: chapterId }
  renderWatchPage()
  window.history.pushState({}, '', `/watch/${id}`)
}

async function markWatched(videoId) {
  try {
    await apiPost(`/api/videos/${videoId}/watched`, {})
    const btn = document.getElementById('watched-btn')
    if (btn) {
      btn.innerHTML = '<i class="fas fa-check-circle text-green-400"></i><span class="text-green-400">Đã xem</span>'
      btn.disabled = true
    }
  } catch (err) { console.error(err) }
}

// ─── ADMIN PAGE ───────────────────────────────────────
function renderAdminPage() {
  if (state.user?.role !== 'admin') { navigate('/'); return }
  document.getElementById('app').innerHTML = `
  <div class="flex h-screen overflow-hidden">
    <aside class="w-56 bg-slate-900 border-r border-slate-800 flex flex-col">
      <div class="p-4 border-b border-slate-800">
        <div class="flex items-center gap-2">
          <div class="w-8 h-8 rounded-lg flex items-center justify-center" style="background: linear-gradient(135deg, #6366f1, #8b5cf6);">
            <i class="fas fa-cog text-white text-sm"></i>
          </div>
          <span class="font-bold text-white">Quản trị</span>
        </div>
      </div>
      <nav class="flex-1 p-3 space-y-1">
        <button onclick="showAdminTab('courses')" id="tab-courses"
          class="admin-tab w-full text-left px-3 py-2.5 rounded-lg text-white bg-indigo-500/20 flex items-center gap-2 text-sm">
          <i class="fas fa-graduation-cap text-indigo-400"></i> Khóa học
        </button>
        <button onclick="showAdminTab('users')" id="tab-users"
          class="admin-tab w-full text-left px-3 py-2.5 rounded-lg text-slate-400 hover:bg-slate-800 flex items-center gap-2 text-sm transition">
          <i class="fas fa-users"></i> Người dùng
        </button>
        <button onclick="showAdminTab('import')" id="tab-import"
          class="admin-tab w-full text-left px-3 py-2.5 rounded-lg text-slate-400 hover:bg-slate-800 flex items-center gap-2 text-sm transition">
          <i class="fas fa-file-import"></i> Import
        </button>
      </nav>
      <div class="p-4 border-t border-slate-800">
        <button onclick="navigate('/')" class="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-slate-400 hover:bg-slate-800 hover:text-white transition text-sm">
          <i class="fas fa-arrow-left"></i> Về trang chính
        </button>
      </div>
    </aside>
    <div class="flex-1 flex flex-col overflow-hidden">
      <header class="bg-slate-900 border-b border-slate-800 px-6 py-4">
        <h1 class="text-white font-semibold text-lg" id="admin-title">Quản lý Khóa học</h1>
      </header>
      <main class="flex-1 overflow-y-auto p-6" id="admin-content">
        <div class="text-center py-10 text-slate-500"><i class="fas fa-spinner fa-spin text-2xl"></i></div>
      </main>
    </div>
  </div>`
  showAdminTab('courses')
}

function showAdminTab(tab) {
  document.querySelectorAll('.admin-tab').forEach(el => {
    el.classList.remove('bg-indigo-500/20', 'text-white')
    el.classList.add('text-slate-400', 'hover:bg-slate-800')
  })
  const activeTab = document.getElementById(`tab-${tab}`)
  if (activeTab) {
    activeTab.classList.add('bg-indigo-500/20', 'text-white')
    activeTab.classList.remove('text-slate-400', 'hover:bg-slate-800')
  }
  if (tab === 'courses') { document.getElementById('admin-title').textContent = 'Quản lý Khóa học'; loadAdminCourses() }
  if (tab === 'users') { document.getElementById('admin-title').textContent = 'Quản lý Người dùng'; loadAdminUsers() }
  if (tab === 'import') { document.getElementById('admin-title').textContent = 'Import Dữ liệu'; showImportTab() }
}

// ─── Admin: Courses ───────────────────────────────────
async function loadAdminCourses() {
  const content = document.getElementById('admin-content')
  content.innerHTML = `<div class="text-center py-10 text-slate-500"><i class="fas fa-spinner fa-spin text-2xl"></i></div>`
  try {
    const courses = await apiGet('/api/courses')
    state.courses = courses
    content.innerHTML = `
    <div class="max-w-5xl mx-auto">
      <div class="flex items-center justify-between mb-6">
        <p class="text-slate-400 text-sm">${courses.length} khóa học</p>
        <button onclick="showCourseModal()" class="btn-primary px-4 py-2 rounded-xl text-white text-sm flex items-center gap-2">
          <i class="fas fa-plus"></i> Thêm khóa học
        </button>
      </div>
      <div class="space-y-4" id="courses-admin-list">
        ${courses.map(c => renderAdminCourseCard(c)).join('')}
        ${courses.length === 0 ? '<div class="text-center py-12 text-slate-500"><i class="fas fa-graduation-cap text-4xl mb-3 block opacity-30"></i><p>Chưa có khóa học nào</p></div>' : ''}
      </div>
    </div>`
  } catch (err) {
    content.innerHTML = `<div class="text-center py-10 text-red-400">Lỗi tải dữ liệu: ${err.message}</div>`
  }
}

function renderAdminCourseCard(c) {
  return `
  <div class="glass rounded-xl overflow-hidden" id="course-card-${c.id}">
    <div class="p-4 flex items-center gap-4">
      <div class="w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0" style="background: linear-gradient(135deg, #6366f120, #8b5cf610);">
        🎓
      </div>
      <div class="flex-1">
        <h3 class="text-white font-semibold">${c.title}</h3>
        <p class="text-slate-500 text-sm">${c.chapter_count || 0} chương · ${c.video_count || 0} video</p>
      </div>
      <div class="flex gap-2">
        <button onclick="toggleChaptersAdmin(${c.id})" class="px-3 py-1.5 rounded-lg bg-slate-700 text-slate-300 hover:bg-slate-600 text-sm transition">
          <i class="fas fa-list mr-1"></i>Chương
        </button>
        <button onclick="showCourseModal(${c.id})" class="px-3 py-1.5 rounded-lg bg-indigo-500/20 text-indigo-300 hover:bg-indigo-500/30 text-sm transition">
          <i class="fas fa-edit"></i>
        </button>
        <button onclick="deleteCourse(${c.id})" class="px-3 py-1.5 rounded-lg bg-red-500/20 text-red-300 hover:bg-red-500/30 text-sm transition">
          <i class="fas fa-trash"></i>
        </button>
      </div>
    </div>
    <div class="hidden border-t border-slate-700" id="chapters-admin-${c.id}">
      <div class="p-4">
        <div class="flex items-center justify-between mb-3">
          <h4 class="text-slate-300 text-sm font-medium">Danh sách chương</h4>
          <button onclick="showChapterModal(${c.id})" class="text-xs px-2 py-1 rounded-lg bg-indigo-500/20 text-indigo-300 hover:bg-indigo-500/30">
            <i class="fas fa-plus mr-1"></i>Thêm chương
          </button>
        </div>
        <div id="chapters-admin-list-${c.id}" class="space-y-2">
          <div class="text-slate-500 text-xs text-center py-2"><i class="fas fa-spinner fa-spin mr-1"></i>Đang tải...</div>
        </div>
      </div>
    </div>
  </div>`
}

async function toggleChaptersAdmin(courseId) {
  const container = document.getElementById(`chapters-admin-${courseId}`)
  if (container.classList.contains('hidden')) {
    container.classList.remove('hidden')
    const listEl = document.getElementById(`chapters-admin-list-${courseId}`)
    try {
      const chapters = await apiGet(`/api/courses/${courseId}/chapters`)
      listEl.innerHTML = chapters.map(ch => `
        <div class="flex items-center gap-3 p-3 rounded-lg bg-slate-800">
          <i class="fas fa-folder text-yellow-500 text-sm flex-shrink-0"></i>
          <div class="flex-1 min-w-0">
            <p class="text-slate-300 text-sm font-medium truncate">${ch.title}</p>
            <p class="text-xs text-slate-500">${ch.video_count || 0} video</p>
          </div>
          <div class="flex gap-1.5">
            <button onclick="toggleVideosAdmin(${ch.id}, this)" class="text-xs px-2 py-1 rounded-lg bg-slate-700 text-slate-400 hover:text-white">
              <i class="fas fa-video mr-1"></i>Video
            </button>
            <button onclick="showVideoModal(${ch.id})" class="text-xs px-2 py-1 rounded-lg bg-green-500/20 text-green-400 hover:bg-green-500/30">
              <i class="fas fa-plus"></i>
            </button>
            <button onclick="showChapterModal(${courseId}, ${ch.id})" class="text-xs px-2 py-1 rounded-lg bg-indigo-500/20 text-indigo-400">
              <i class="fas fa-edit"></i>
            </button>
            <button onclick="deleteChapter(${ch.id}, ${courseId})" class="text-xs px-2 py-1 rounded-lg bg-red-500/20 text-red-400">
              <i class="fas fa-trash"></i>
            </button>
          </div>
        </div>
        <div class="hidden pl-4" id="videos-admin-${ch.id}"></div>`).join('') 
        || '<p class="text-slate-500 text-xs text-center py-3">Chưa có chương</p>'
    } catch (err) {
      listEl.innerHTML = `<p class="text-red-400 text-xs">Lỗi tải dữ liệu</p>`
    }
  } else {
    container.classList.add('hidden')
  }
}

async function toggleVideosAdmin(chapterId, btn) {
  const container = document.getElementById(`videos-admin-${chapterId}`)
  if (container.classList.contains('hidden')) {
    container.classList.remove('hidden')
    container.innerHTML = `<div class="text-slate-500 text-xs py-2"><i class="fas fa-spinner fa-spin mr-1"></i>Đang tải...</div>`
    try {
      const videos = await apiGet(`/api/chapters/${chapterId}/videos`)
      container.innerHTML = `<div class="space-y-1 py-2">
        ${videos.map(v => `
          <div class="flex items-center gap-2 p-2 rounded-lg bg-slate-700/50">
            <i class="fas fa-play-circle text-indigo-400 text-xs flex-shrink-0"></i>
            <div class="flex-1 min-w-0">
              <p class="text-slate-300 text-xs truncate">${v.title}</p>
              ${v.duration ? `<p class="text-xs text-slate-500">${v.duration}</p>` : ''}
            </div>
            <div class="flex gap-1">
              <button onclick="showVideoModal(${chapterId}, ${v.id})" class="text-xs p-1 text-indigo-400 hover:text-indigo-300">
                <i class="fas fa-edit"></i>
              </button>
              <button onclick="deleteVideo(${v.id}, ${chapterId})" class="text-xs p-1 text-red-400 hover:text-red-300">
                <i class="fas fa-trash"></i>
              </button>
            </div>
          </div>`).join('')}
        ${videos.length === 0 ? '<p class="text-slate-500 text-xs text-center py-2">Chưa có video</p>' : ''}
      </div>`
    } catch (err) {
      container.innerHTML = `<p class="text-red-400 text-xs">Lỗi</p>`
    }
  } else {
    container.classList.add('hidden')
  }
}

// ─── Admin: Users ─────────────────────────────────────
async function loadAdminUsers() {
  const content = document.getElementById('admin-content')
  content.innerHTML = `<div class="text-center py-10 text-slate-500"><i class="fas fa-spinner fa-spin text-2xl"></i></div>`
  try {
    const users = await apiGet('/api/users')
    content.innerHTML = `
    <div class="max-w-3xl mx-auto">
      <div class="flex items-center justify-between mb-6">
        <p class="text-slate-400 text-sm">${users.length} người dùng</p>
        <button onclick="showUserModal()" class="btn-primary px-4 py-2 rounded-xl text-white text-sm flex items-center gap-2">
          <i class="fas fa-plus"></i> Thêm người dùng
        </button>
      </div>
      <div class="space-y-3">
        ${users.map(u => `
          <div class="glass rounded-xl p-4 flex items-center gap-4">
            <div class="w-10 h-10 rounded-full flex items-center justify-center font-bold" style="background: linear-gradient(135deg, #6366f1, #8b5cf6);">
              ${u.username[0].toUpperCase()}
            </div>
            <div class="flex-1">
              <p class="text-white font-medium">${u.username}</p>
              <p class="text-xs text-slate-500">${u.role === 'admin' ? '👑 Admin' : '👤 Viewer'} · Tham gia ${new Date(u.created_at).toLocaleDateString('vi-VN')}</p>
            </div>
            <div class="flex gap-2">
              <button onclick="showChangePasswordModal(${u.id})" class="px-3 py-1.5 text-xs rounded-lg bg-slate-700 text-slate-300 hover:bg-slate-600">
                <i class="fas fa-key mr-1"></i>Đổi mật khẩu
              </button>
              ${u.id !== 1 ? `<button onclick="deleteUser(${u.id})" class="px-3 py-1.5 text-xs rounded-lg bg-red-500/20 text-red-300 hover:bg-red-500/30">
                <i class="fas fa-trash"></i>
              </button>` : ''}
            </div>
          </div>`).join('')}
      </div>
    </div>`
  } catch (err) {
    content.innerHTML = `<div class="text-center py-10 text-red-400">Lỗi: ${err.message}</div>`
  }
}

// ─── Import Tab ────────────────────────────────────────
function showImportTab() {
  document.getElementById('admin-content').innerHTML = `
  <div class="max-w-3xl mx-auto space-y-6">
    <div class="glass rounded-xl p-6">
      <h3 class="text-white font-semibold mb-2 flex items-center gap-2"><i class="fas fa-link text-indigo-400"></i> Lấy ID từ Google Drive</h3>
      <p class="text-slate-400 text-sm mb-4">Nhập link Google Drive để tự động lấy File ID hoặc Folder ID</p>
      <div class="flex gap-3">
        <input type="text" id="drive-link-input" placeholder="https://drive.google.com/file/d/..." 
          class="flex-1 px-4 py-2.5 rounded-xl bg-slate-800 border border-slate-700 text-white placeholder-slate-500 text-sm focus:outline-none focus:border-indigo-500">
        <button onclick="extractDriveId()" class="btn-primary px-4 py-2.5 rounded-xl text-white text-sm">
          <i class="fas fa-magic mr-1"></i>Lấy ID
        </button>
      </div>
      <div id="drive-id-result" class="hidden mt-3 p-3 rounded-lg bg-slate-800 border border-slate-700"></div>
    </div>
    
    <div class="glass rounded-xl p-6">
      <h3 class="text-white font-semibold mb-2 flex items-center gap-2"><i class="fas fa-upload text-green-400"></i> Import hàng loạt (JSON)</h3>
      <p class="text-slate-400 text-sm mb-4">Paste JSON danh sách video để import nhanh vào chương</p>
      <div class="mb-3">
        <label class="text-xs text-slate-400 mb-1 block">Định dạng JSON mẫu:</label>
        <pre class="bg-slate-800 rounded-lg p-3 text-xs text-green-400 overflow-x-auto">[
  {"title": "Bài 1: Giới thiệu", "drive_file_id": "FILE_ID", "duration": "10:30"},
  {"title": "Bài 2: Cài đặt", "drive_file_id": "FILE_ID", "duration": "15:00"}
]</pre>
      </div>
      <div class="mb-3">
        <label class="text-xs text-slate-400 mb-1 block">Chọn chương đích:</label>
        <select id="import-chapter-select" class="w-full px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-white text-sm focus:outline-none focus:border-indigo-500">
          <option value="">-- Chọn chương --</option>
        </select>
      </div>
      <textarea id="import-json" rows="6" placeholder='[{"title": "...", "drive_file_id": "...", "duration": "..."}]'
        class="w-full px-4 py-3 rounded-xl bg-slate-800 border border-slate-700 text-white placeholder-slate-500 text-sm focus:outline-none focus:border-indigo-500 font-mono mb-3"></textarea>
      <button onclick="importVideos()" class="btn-primary px-4 py-2 rounded-xl text-white text-sm flex items-center gap-2">
        <i class="fas fa-file-import"></i> Import Video
      </button>
      <div id="import-result" class="hidden mt-3"></div>
    </div>
    
    <div class="glass rounded-xl p-6">
      <h3 class="text-white font-semibold mb-4 flex items-center gap-2"><i class="fas fa-info-circle text-blue-400"></i> Hướng dẫn lấy Drive ID</h3>
      <div class="space-y-3 text-sm text-slate-400">
        <div class="flex gap-3"><span class="w-6 h-6 rounded-full bg-indigo-500/20 text-indigo-400 flex-shrink-0 flex items-center justify-center text-xs font-bold">1</span><p>Mở file video trên Google Drive, nhấn chuột phải → <strong class="text-white">Chia sẻ</strong> → đặt <strong class="text-white">Bất kỳ ai có liên kết</strong></p></div>
        <div class="flex gap-3"><span class="w-6 h-6 rounded-full bg-indigo-500/20 text-indigo-400 flex-shrink-0 flex items-center justify-center text-xs font-bold">2</span><p>Copy link, dán vào ô trên để lấy File ID tự động</p></div>
        <div class="flex gap-3"><span class="w-6 h-6 rounded-full bg-indigo-500/20 text-indigo-400 flex-shrink-0 flex items-center justify-center text-xs font-bold">3</span><p>Link dạng: <code class="bg-slate-800 px-1 py-0.5 rounded text-green-400">drive.google.com/file/d/<strong>FILE_ID</strong>/view</code></p></div>
      </div>
    </div>
  </div>`

  // Load chapters for select
  apiGet('/api/courses').then(courses => {
    const promises = courses.map(c => apiGet(`/api/courses/${c.id}/chapters`).then(chs => ({ course: c, chapters: chs })))
    Promise.all(promises).then(results => {
      const select = document.getElementById('import-chapter-select')
      results.forEach(({ course, chapters }) => {
        if (chapters.length) {
          const optgroup = document.createElement('optgroup')
          optgroup.label = course.title
          chapters.forEach(ch => {
            const opt = document.createElement('option')
            opt.value = ch.id
            opt.textContent = ch.title
            optgroup.appendChild(opt)
          })
          select.appendChild(optgroup)
        }
      })
    })
  })
}

function extractDriveId() {
  const link = document.getElementById('drive-link-input').value.trim()
  const resultEl = document.getElementById('drive-id-result')
  
  // Extract file ID: /file/d/ID/ or ?id=ID
  const fileMatch = link.match(/\/file\/d\/([a-zA-Z0-9_-]+)/) || link.match(/[?&]id=([a-zA-Z0-9_-]+)/)
  // Extract folder ID: /folders/ID
  const folderMatch = link.match(/\/folders\/([a-zA-Z0-9_-]+)/)
  
  if (fileMatch) {
    resultEl.innerHTML = `
      <p class="text-xs text-slate-400 mb-1">File ID:</p>
      <div class="flex items-center gap-2">
        <code class="text-green-400 text-sm flex-1 break-all">${fileMatch[1]}</code>
        <button onclick="copyToClipboard('${fileMatch[1]}')" class="text-xs px-2 py-1 rounded bg-slate-700 text-slate-300 hover:text-white flex-shrink-0">
          <i class="fas fa-copy"></i>
        </button>
      </div>
      <p class="text-xs text-slate-500 mt-2">Preview: <a href="https://drive.google.com/file/d/${fileMatch[1]}/preview" target="_blank" class="text-indigo-400 hover:underline">Xem thử</a></p>`
    resultEl.classList.remove('hidden')
  } else if (folderMatch) {
    resultEl.innerHTML = `
      <p class="text-xs text-slate-400 mb-1">Folder ID:</p>
      <div class="flex items-center gap-2">
        <code class="text-yellow-400 text-sm flex-1 break-all">${folderMatch[1]}</code>
        <button onclick="copyToClipboard('${folderMatch[1]}')" class="text-xs px-2 py-1 rounded bg-slate-700 text-slate-300 hover:text-white flex-shrink-0">
          <i class="fas fa-copy"></i>
        </button>
      </div>`
    resultEl.classList.remove('hidden')
  } else {
    resultEl.innerHTML = `<p class="text-red-400 text-sm">Không tìm thấy ID. Vui lòng kiểm tra lại link.</p>`
    resultEl.classList.remove('hidden')
  }
}

async function importVideos() {
  const chapterId = document.getElementById('import-chapter-select').value
  const jsonText = document.getElementById('import-json').value.trim()
  const resultEl = document.getElementById('import-result')
  
  if (!chapterId) { showToast('Vui lòng chọn chương đích', 'error'); return }
  if (!jsonText) { showToast('Vui lòng nhập dữ liệu JSON', 'error'); return }
  
  let videos
  try { videos = JSON.parse(jsonText) } catch { showToast('JSON không hợp lệ', 'error'); return }
  if (!Array.isArray(videos)) { showToast('Dữ liệu phải là mảng JSON', 'error'); return }
  
  resultEl.innerHTML = `<div class="text-slate-400 text-sm"><i class="fas fa-spinner fa-spin mr-2"></i>Đang import ${videos.length} video...</div>`
  resultEl.classList.remove('hidden')
  
  let success = 0, failed = 0
  for (let i = 0; i < videos.length; i++) {
    const v = videos[i]
    try {
      await apiPost(`/api/chapters/${chapterId}/videos`, {
        title: v.title, drive_file_id: v.drive_file_id, duration: v.duration || null,
        description: v.description || null, sort_order: i + 1
      })
      success++
    } catch { failed++ }
  }
  resultEl.innerHTML = `<div class="${failed > 0 ? 'text-yellow-400' : 'text-green-400'} text-sm">
    ✓ Import xong: ${success} thành công${failed > 0 ? `, ${failed} thất bại` : ''}
  </div>`
}

// ─── Modals ────────────────────────────────────────────
function showModal(content) {
  const overlay = document.createElement('div')
  overlay.id = 'modal-overlay'
  overlay.className = 'modal-overlay fixed inset-0 z-50 flex items-center justify-center p-4'
  overlay.onclick = (e) => { if (e.target === overlay) closeModal() }
  overlay.innerHTML = `<div class="glass rounded-2xl w-full max-w-lg p-6 fade-in relative">${content}</div>`
  document.body.appendChild(overlay)
}

function closeModal() {
  document.getElementById('modal-overlay')?.remove()
}

function showCourseModal(courseId = null) {
  const course = courseId ? state.courses.find(c => c.id === courseId) : null
  showModal(`
    <div class="flex items-center justify-between mb-5">
      <h3 class="text-white font-semibold text-lg">${course ? 'Sửa khóa học' : 'Thêm khóa học'}</h3>
      <button onclick="closeModal()" class="text-slate-400 hover:text-white"><i class="fas fa-times"></i></button>
    </div>
    <form onsubmit="saveCourse(event, ${courseId})" class="space-y-4">
      <div>
        <label class="text-sm text-slate-400 mb-1 block">Tên khóa học *</label>
        <input type="text" name="title" value="${course?.title || ''}" required placeholder="VD: JavaScript Cơ Bản"
          class="w-full px-4 py-2.5 rounded-xl bg-slate-800 border border-slate-700 text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500 text-sm">
      </div>
      <div>
        <label class="text-sm text-slate-400 mb-1 block">Mô tả</label>
        <textarea name="description" rows="3" placeholder="Mô tả khóa học..."
          class="w-full px-4 py-2.5 rounded-xl bg-slate-800 border border-slate-700 text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500 text-sm">${course?.description || ''}</textarea>
      </div>
      <div>
        <label class="text-sm text-slate-400 mb-1 block">Google Drive Folder ID (tùy chọn)</label>
        <input type="text" name="drive_folder_id" value="${course?.drive_folder_id || ''}" placeholder="Folder ID từ Google Drive"
          class="w-full px-4 py-2.5 rounded-xl bg-slate-800 border border-slate-700 text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500 text-sm">
      </div>
      <div>
        <label class="text-sm text-slate-400 mb-1 block">Thứ tự hiển thị</label>
        <input type="number" name="sort_order" value="${course?.sort_order || 0}" min="0"
          class="w-full px-4 py-2.5 rounded-xl bg-slate-800 border border-slate-700 text-white focus:outline-none focus:border-indigo-500 text-sm">
      </div>
      <div class="flex gap-3 pt-2">
        <button type="button" onclick="closeModal()" class="flex-1 py-2.5 rounded-xl border border-slate-700 text-slate-400 hover:text-white transition text-sm">Hủy</button>
        <button type="submit" class="flex-1 py-2.5 rounded-xl btn-primary text-white text-sm">
          <i class="fas fa-save mr-2"></i>${course ? 'Lưu thay đổi' : 'Thêm mới'}
        </button>
      </div>
    </form>`)
}

async function saveCourse(e, courseId) {
  e.preventDefault()
  const form = e.target
  const data = {
    title: form.title.value, description: form.description.value,
    drive_folder_id: form.drive_folder_id.value, sort_order: parseInt(form.sort_order.value) || 0
  }
  try {
    if (courseId) await apiPut(`/api/courses/${courseId}`, data)
    else await apiPost('/api/courses', data)
    closeModal()
    showToast(courseId ? 'Đã cập nhật khóa học' : 'Đã thêm khóa học', 'success')
    loadAdminCourses()
  } catch (err) {
    showToast(err.response?.data?.error || 'Lỗi lưu dữ liệu', 'error')
  }
}

async function deleteCourse(courseId) {
  if (!confirm('Xóa khóa học này? Tất cả chương và video bên trong cũng bị xóa!')) return
  try {
    await apiDelete(`/api/courses/${courseId}`)
    showToast('Đã xóa khóa học', 'success')
    loadAdminCourses()
  } catch (err) {
    showToast('Lỗi xóa dữ liệu', 'error')
  }
}

function showChapterModal(courseId, chapterId = null) {
  showModal(`
    <div class="flex items-center justify-between mb-5">
      <h3 class="text-white font-semibold text-lg">${chapterId ? 'Sửa chương' : 'Thêm chương'}</h3>
      <button onclick="closeModal()" class="text-slate-400 hover:text-white"><i class="fas fa-times"></i></button>
    </div>
    <form onsubmit="saveChapter(event, ${courseId}, ${chapterId})" class="space-y-4">
      <div>
        <label class="text-sm text-slate-400 mb-1 block">Tên chương *</label>
        <input type="text" name="title" required placeholder="VD: Chương 1: Giới thiệu"
          class="w-full px-4 py-2.5 rounded-xl bg-slate-800 border border-slate-700 text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500 text-sm">
      </div>
      <div>
        <label class="text-sm text-slate-400 mb-1 block">Mô tả</label>
        <textarea name="description" rows="2" placeholder="Mô tả chương..."
          class="w-full px-4 py-2.5 rounded-xl bg-slate-800 border border-slate-700 text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500 text-sm"></textarea>
      </div>
      <div>
        <label class="text-sm text-slate-400 mb-1 block">Thứ tự</label>
        <input type="number" name="sort_order" value="0" min="0"
          class="w-full px-4 py-2.5 rounded-xl bg-slate-800 border border-slate-700 text-white focus:outline-none focus:border-indigo-500 text-sm">
      </div>
      <div class="flex gap-3 pt-2">
        <button type="button" onclick="closeModal()" class="flex-1 py-2.5 rounded-xl border border-slate-700 text-slate-400 hover:text-white transition text-sm">Hủy</button>
        <button type="submit" class="flex-1 py-2.5 rounded-xl btn-primary text-white text-sm">Lưu</button>
      </div>
    </form>`)
}

async function saveChapter(e, courseId, chapterId) {
  e.preventDefault()
  const form = e.target
  const data = { title: form.title.value, description: form.description.value, sort_order: parseInt(form.sort_order.value) || 0 }
  try {
    if (chapterId) await apiPut(`/api/chapters/${chapterId}`, data)
    else await apiPost(`/api/courses/${courseId}/chapters`, data)
    closeModal()
    showToast(chapterId ? 'Đã cập nhật chương' : 'Đã thêm chương', 'success')
    toggleChaptersAdmin(courseId)
    setTimeout(() => toggleChaptersAdmin(courseId), 100)
  } catch (err) {
    showToast('Lỗi lưu dữ liệu', 'error')
  }
}

async function deleteChapter(chapterId, courseId) {
  if (!confirm('Xóa chương này? Tất cả video bên trong cũng bị xóa!')) return
  try {
    await apiDelete(`/api/chapters/${chapterId}`)
    showToast('Đã xóa chương', 'success')
    toggleChaptersAdmin(courseId)
    setTimeout(() => toggleChaptersAdmin(courseId), 100)
  } catch {
    showToast('Lỗi xóa dữ liệu', 'error')
  }
}

function showVideoModal(chapterId, videoId = null) {
  showModal(`
    <div class="flex items-center justify-between mb-5">
      <h3 class="text-white font-semibold text-lg">${videoId ? 'Sửa video' : 'Thêm video'}</h3>
      <button onclick="closeModal()" class="text-slate-400 hover:text-white"><i class="fas fa-times"></i></button>
    </div>
    <form onsubmit="saveVideo(event, ${chapterId}, ${videoId})" class="space-y-4">
      <div>
        <label class="text-sm text-slate-400 mb-1 block">Tên video *</label>
        <input type="text" name="title" required placeholder="VD: Bài 1: Giới thiệu"
          class="w-full px-4 py-2.5 rounded-xl bg-slate-800 border border-slate-700 text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500 text-sm">
      </div>
      <div>
        <label class="text-sm text-slate-400 mb-1 block">Google Drive File ID hoặc Link *</label>
        <div class="flex gap-2">
          <input type="text" name="drive_file_id" required placeholder="File ID hoặc paste link Drive"
            class="flex-1 px-4 py-2.5 rounded-xl bg-slate-800 border border-slate-700 text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500 text-sm"
            oninput="autoExtractId(this)">
          <button type="button" onclick="previewDriveVideo()" class="px-3 py-2 rounded-xl bg-slate-700 text-slate-300 hover:text-white text-sm flex-shrink-0">
            <i class="fas fa-eye"></i>
          </button>
        </div>
        <p class="text-xs text-slate-500 mt-1">Hỗ trợ link đầy đủ hoặc chỉ File ID</p>
      </div>
      <div class="grid grid-cols-2 gap-3">
        <div>
          <label class="text-sm text-slate-400 mb-1 block">Thời lượng</label>
          <input type="text" name="duration" placeholder="15:30"
            class="w-full px-4 py-2.5 rounded-xl bg-slate-800 border border-slate-700 text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500 text-sm">
        </div>
        <div>
          <label class="text-sm text-slate-400 mb-1 block">Thứ tự</label>
          <input type="number" name="sort_order" value="0" min="0"
            class="w-full px-4 py-2.5 rounded-xl bg-slate-800 border border-slate-700 text-white focus:outline-none focus:border-indigo-500 text-sm">
        </div>
      </div>
      <div>
        <label class="text-sm text-slate-400 mb-1 block">Mô tả</label>
        <textarea name="description" rows="2" placeholder="Mô tả video..."
          class="w-full px-4 py-2.5 rounded-xl bg-slate-800 border border-slate-700 text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500 text-sm"></textarea>
      </div>
      <div id="video-preview-small" class="hidden rounded-lg overflow-hidden" style="padding-top: 25%; position: relative;">
        <iframe id="preview-iframe" class="absolute inset-0 w-full h-full" allow="autoplay" allowfullscreen></iframe>
      </div>
      <div class="flex gap-3 pt-2">
        <button type="button" onclick="closeModal()" class="flex-1 py-2.5 rounded-xl border border-slate-700 text-slate-400 hover:text-white transition text-sm">Hủy</button>
        <button type="submit" class="flex-1 py-2.5 rounded-xl btn-primary text-white text-sm">
          <i class="fas fa-save mr-2"></i>Lưu
        </button>
      </div>
    </form>`)
}

function autoExtractId(input) {
  const val = input.value.trim()
  const match = val.match(/\/file\/d\/([a-zA-Z0-9_-]+)/) || val.match(/[?&]id=([a-zA-Z0-9_-]+)/)
  if (match) input.value = match[1]
}

function previewDriveVideo() {
  const modal = document.getElementById('modal-overlay')
  const fileId = modal?.querySelector('[name="drive_file_id"]')?.value
  if (!fileId) return
  const preview = document.getElementById('video-preview-small')
  const iframe = document.getElementById('preview-iframe')
  iframe.src = `https://drive.google.com/file/d/${fileId}/preview`
  preview.classList.remove('hidden')
}

async function saveVideo(e, chapterId, videoId) {
  e.preventDefault()
  const form = e.target
  const data = {
    title: form.title.value, drive_file_id: form.drive_file_id.value,
    duration: form.duration.value || null, description: form.description.value,
    sort_order: parseInt(form.sort_order.value) || 0
  }
  try {
    if (videoId) await apiPut(`/api/videos/${videoId}`, data)
    else await apiPost(`/api/chapters/${chapterId}/videos`, data)
    closeModal()
    showToast(videoId ? 'Đã cập nhật video' : 'Đã thêm video', 'success')
    toggleVideosAdmin(chapterId, null)
    setTimeout(() => toggleVideosAdmin(chapterId, null), 100)
  } catch (err) {
    showToast(err.response?.data?.error || 'Lỗi lưu dữ liệu', 'error')
  }
}

async function deleteVideo(videoId, chapterId) {
  if (!confirm('Xóa video này?')) return
  try {
    await apiDelete(`/api/videos/${videoId}`)
    showToast('Đã xóa video', 'success')
    toggleVideosAdmin(chapterId, null)
    setTimeout(() => toggleVideosAdmin(chapterId, null), 100)
  } catch {
    showToast('Lỗi xóa dữ liệu', 'error')
  }
}

function showUserModal() {
  showModal(`
    <div class="flex items-center justify-between mb-5">
      <h3 class="text-white font-semibold text-lg">Thêm người dùng</h3>
      <button onclick="closeModal()" class="text-slate-400 hover:text-white"><i class="fas fa-times"></i></button>
    </div>
    <form onsubmit="saveUser(event)" class="space-y-4">
      <div>
        <label class="text-sm text-slate-400 mb-1 block">Tên đăng nhập *</label>
        <input type="text" name="username" required placeholder="username" autocomplete="off"
          class="w-full px-4 py-2.5 rounded-xl bg-slate-800 border border-slate-700 text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500 text-sm">
      </div>
      <div>
        <label class="text-sm text-slate-400 mb-1 block">Mật khẩu *</label>
        <input type="password" name="password" required placeholder="Tối thiểu 6 ký tự" autocomplete="new-password"
          class="w-full px-4 py-2.5 rounded-xl bg-slate-800 border border-slate-700 text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500 text-sm">
      </div>
      <div>
        <label class="text-sm text-slate-400 mb-1 block">Vai trò</label>
        <select name="role" class="w-full px-4 py-2.5 rounded-xl bg-slate-800 border border-slate-700 text-white focus:outline-none focus:border-indigo-500 text-sm">
          <option value="viewer">👤 Viewer (Chỉ xem)</option>
          <option value="admin">👑 Admin (Quản trị)</option>
        </select>
      </div>
      <div class="flex gap-3 pt-2">
        <button type="button" onclick="closeModal()" class="flex-1 py-2.5 rounded-xl border border-slate-700 text-slate-400 hover:text-white transition text-sm">Hủy</button>
        <button type="submit" class="flex-1 py-2.5 rounded-xl btn-primary text-white text-sm">Thêm mới</button>
      </div>
    </form>`)
}

async function saveUser(e) {
  e.preventDefault()
  const form = e.target
  try {
    await apiPost('/api/users', { username: form.username.value, password: form.password.value, role: form.role.value })
    closeModal()
    showToast('Đã thêm người dùng', 'success')
    loadAdminUsers()
  } catch (err) {
    showToast(err.response?.data?.error || 'Lỗi tạo tài khoản', 'error')
  }
}

function showChangePasswordModal(userId) {
  showModal(`
    <div class="flex items-center justify-between mb-5">
      <h3 class="text-white font-semibold text-lg">Đổi mật khẩu</h3>
      <button onclick="closeModal()" class="text-slate-400 hover:text-white"><i class="fas fa-times"></i></button>
    </div>
    <form onsubmit="changePassword(event, ${userId})" class="space-y-4">
      <div>
        <label class="text-sm text-slate-400 mb-1 block">Mật khẩu mới *</label>
        <input type="password" name="password" required placeholder="Tối thiểu 6 ký tự" autocomplete="new-password"
          class="w-full px-4 py-2.5 rounded-xl bg-slate-800 border border-slate-700 text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500 text-sm">
      </div>
      <div class="flex gap-3 pt-2">
        <button type="button" onclick="closeModal()" class="flex-1 py-2.5 rounded-xl border border-slate-700 text-slate-400 hover:text-white transition text-sm">Hủy</button>
        <button type="submit" class="flex-1 py-2.5 rounded-xl btn-primary text-white text-sm">Đổi mật khẩu</button>
      </div>
    </form>`)
}

async function changePassword(e, userId) {
  e.preventDefault()
  const password = e.target.password.value
  try {
    await apiPut(`/api/users/${userId}/password`, { password })
    closeModal()
    showToast('Đã đổi mật khẩu', 'success')
  } catch (err) {
    showToast(err.response?.data?.error || 'Lỗi đổi mật khẩu', 'error')
  }
}

async function deleteUser(userId) {
  if (!confirm('Xóa người dùng này?')) return
  try {
    await apiDelete(`/api/users/${userId}`)
    showToast('Đã xóa người dùng', 'success')
    loadAdminUsers()
  } catch {
    showToast('Lỗi xóa người dùng', 'error')
  }
}

// ─── Utilities ────────────────────────────────────────
function showToast(msg, type = 'info') {
  const colors = { success: 'bg-green-500', error: 'bg-red-500', info: 'bg-indigo-500' }
  const toast = document.createElement('div')
  toast.className = `fixed bottom-4 right-4 z-50 px-4 py-3 rounded-xl text-white text-sm font-medium shadow-lg flex items-center gap-2 fade-in ${colors[type]}`
  toast.innerHTML = `${type === 'success' ? '<i class="fas fa-check-circle"></i>' : type === 'error' ? '<i class="fas fa-exclamation-circle"></i>' : '<i class="fas fa-info-circle"></i>'} ${msg}`
  document.body.appendChild(toast)
  setTimeout(() => toast.remove(), 3000)
}

function copyToClipboard(text) {
  navigator.clipboard.writeText(text).then(() => showToast('Đã copy!', 'success'))
}

function toggleSidebar() {
  const sidebar = document.getElementById('sidebar')
  sidebar?.classList.toggle('open')
}

function closeSidebar() {
  document.getElementById('sidebar')?.classList.remove('open')
}

// ─── App Init ──────────────────────────────────────────
async function init() {
  state.user = await checkAuth()
  render()
}

init()
