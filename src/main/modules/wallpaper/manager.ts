import { app, BrowserWindow, dialog, ipcMain, powerMonitor, screen, type Display } from 'electron'
import { randomUUID } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { basename, dirname, extname, isAbsolute, join, relative } from 'node:path'
import type { WallpaperConfig, WallpaperItem, WallpaperProps, WallpaperState } from '@shared/ipc-types'
import { broadcast, loadPage, preloadPath } from '../../windows/common'
import { attachToDesktop, findDesktopHost, foregroundIsFullscreen, isAttached, isDesktopHostValid, placeOnDesktop, refreshSystemWallpaper, type DesktopHost } from './desktop'

const VIDEO_EXT = new Set(['.mp4', '.webm', '.mkv', '.mov', '.m4v'])
const IMAGE_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp', '.bmp', '.gif', '.avif'])
const WEB_EXT = new Set(['.html', '.htm'])

const DEFAULT_PROPS: WallpaperProps = { fit: 'cover', volume: 50, muted: true, speed: 1, interval: 10 }

const BUILTINS: { id: string; name: string; dir: string }[] = [
  { id: 'builtin-aurora', name: '极光', dir: 'aurora' },
  { id: 'builtin-stardust', name: '星尘', dir: 'stardust' },
  { id: 'builtin-clock', name: '时光', dir: 'clock' }
]

interface Persisted {
  items: WallpaperItem[]
  assign: Record<string, string>
  paused: boolean
  pauseOnFullscreen: boolean
  pauseOnBattery: boolean
}

interface Host {
  win: BrowserWindow
  displayId: number
  itemId: string
  web: boolean
}

const file = () => join(app.getPath('userData'), 'wallpapers.json')
let data: Persisted | null = null
const hosts = new Map<number, Host>()
let desktop: DesktopHost | null = null
let autoPaused: WallpaperState['autoPaused'] = null
let poll: NodeJS.Timeout | null = null
let listener: (() => void) | null = null

const builtinRoot = () => join(app.getAppPath(), 'resources', 'wallpapers')

function load(): Persisted {
  if (data) return data
  let saved: Partial<Persisted> = {}
  try {
    if (existsSync(file())) saved = JSON.parse(readFileSync(file(), 'utf8'))
  } catch (err) {
    console.error('[wallpaper] settings unreadable, using defaults', err)
  }
  const items = (saved.items ?? []).filter((i) => !i.builtin)
  const savedBuiltins = new Map((saved.items ?? []).filter((i) => i.builtin).map((i) => [i.id, i]))
  const builtins: WallpaperItem[] = BUILTINS.map((b) => ({
    id: b.id,
    name: b.name,
    type: 'web',
    source: join(builtinRoot(), b.dir, 'index.html'),
    builtin: true,
    props: { ...DEFAULT_PROPS, ...savedBuiltins.get(b.id)?.props },
    createdAt: 0
  }))
  data = {
    items: [...builtins, ...items.map((i) => ({ ...i, props: { ...DEFAULT_PROPS, ...i.props } }))],
    assign: saved.assign ?? {},
    paused: saved.paused ?? false,
    pauseOnFullscreen: saved.pauseOnFullscreen ?? true,
    pauseOnBattery: saved.pauseOnBattery ?? true
  }
  return data
}

function save() {
  writeFileSync(file(), JSON.stringify(load(), null, 1), 'utf8')
}

export function getWallpaperState(): WallpaperState {
  const d = load()
  return { ...d, autoPaused, supported: process.platform === 'win32' && (desktop ?? findDesktopHost()) !== null }
}

export function onWallpaperState(fn: () => void) {
  listener = fn
}

export function getWallpaper(id: string) {
  return load().items.find((i) => i.id === id)
}

function notify() {
  broadcast('wallpapers-changed', getWallpaperState())
  listener?.()
  for (const h of hosts.values()) pushConfig(h)
}

const isPaused = () => load().paused || autoPaused !== null

function pushConfig(h: Host) {
  if (h.win.isDestroyed()) return
  if (h.web) {
    // Web wallpapers can't be paused from outside; hiding their window stops rendering (background throttling).
    if (isPaused()) h.win.hide()
    else if (!h.win.isVisible()) {
      h.win.showInactive()
      const disp = displayById(h.displayId)
      if (desktop && disp) placeOnDesktop(h.win, desktop, disp)
    }
    const item = getWallpaper(h.itemId)
    h.win.webContents.setAudioMuted(!item || item.props.muted)
    return
  }
  const cfg: WallpaperConfig = { item: getWallpaper(h.itemId) ?? null, paused: isPaused() }
  h.win.webContents.send('wallpaper-config', cfg)
}

export function getHostConfig(sender: Electron.WebContents): WallpaperConfig | null {
  for (const h of hosts.values()) if (h.win.webContents === sender) return { item: getWallpaper(h.itemId) ?? null, paused: isPaused() }
  return null
}

const displayById = (id: number) => screen.getAllDisplays().find((d) => d.id === id)

/** Address the host window loads for a web wallpaper. */
function webUrl(item: WallpaperItem) {
  if (/^https?:\/\//i.test(item.source)) return item.source
  return `suxin://wp/${item.id}/${encodeURIComponent(basename(item.source))}`
}

function createHost(display: Display, item: WallpaperItem): Host | null {
  desktop = desktop && existsDesktop(desktop) ? desktop : findDesktopHost()
  if (!desktop) return null
  const web = item.type === 'web'
  const win = new BrowserWindow({
    ...display.bounds,
    frame: false,
    show: false,
    resizable: false,
    movable: false,
    focusable: false,
    skipTaskbar: true,
    hasShadow: false,
    // Without this Electron clamps the window to the work area and the strip behind the taskbar stays uncovered.
    enableLargerThanScreen: true,
    // No invisible resize border, so the page fills the window exactly.
    thickFrame: false,
    backgroundColor: '#000000',
    title: '素心壁纸',
    webPreferences: web
      ? // Third-party pages: no preload, fully sandboxed.
        { contextIsolation: true, nodeIntegration: false, sandbox: true, autoplayPolicy: 'no-user-gesture-required', backgroundThrottling: true }
      : { preload: preloadPath, contextIsolation: true, nodeIntegration: false, sandbox: true, autoplayPolicy: 'no-user-gesture-required', backgroundThrottling: false }
  })
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  if (web) win.webContents.on('will-navigate', (e, url) => /^(https?|suxin):/.test(url) || e.preventDefault())
  const host: Host = { win, displayId: display.id, itemId: item.id, web }
  win.once('ready-to-show', () => {
    if (!desktop || win.isDestroyed()) return
    attachToDesktop(win, desktop, display)
    // Wake Chromium's compositor explicitly when created with show: false.
    if (!isPaused() || !web) {
      win.showInactive()
      placeOnDesktop(win, desktop, displayById(display.id) ?? display)
    }
    pushConfig(host)
    // Showing the window can make Chromium restore its own bounds; place it once more afterwards.
    setTimeout(() => !win.isDestroyed() && desktop && placeOnDesktop(win, desktop, displayById(display.id) ?? display), 400)
  })
  win.on('closed', () => {
    if (hosts.get(display.id)?.win === win) hosts.delete(display.id)
  })
  if (web) win.loadURL(webUrl(item))
  else loadPage(win, 'wallpaper')
  return host
}

function existsDesktop(d: DesktopHost) {
  if (!isDesktopHostValid(d)) return false
  for (const h of hosts.values()) if (!h.win.isDestroyed()) return isAttached(h.win, d)
  return true
}

/** Makes the running host windows match `assign` (create, replace, move, remove). */
function sync() {
  const d = load()
  const displays = screen.getAllDisplays()
  for (const [displayId, h] of [...hosts]) {
    const itemId = d.assign[String(displayId)]
    const item = itemId ? getWallpaper(itemId) : undefined
    if (!item || !displays.some((x) => x.id === displayId) || (item.type === 'web') !== h.web || (h.web && item.id !== h.itemId)) {
      h.win.destroy()
      hosts.delete(displayId)
    }
  }
  for (const display of displays) {
    const item = getWallpaper(d.assign[String(display.id)] ?? '')
    if (!item) continue
    const existing = hosts.get(display.id)
    if (existing) {
      existing.itemId = item.id
      if (desktop) placeOnDesktop(existing.win, desktop, display)
      pushConfig(existing)
    } else {
      const h = createHost(display, item)
      if (h) hosts.set(display.id, h)
    }
  }
  if (!hosts.size) refreshSystemWallpaper()
  updatePolling()
}

function updatePolling() {
  const need = hosts.size > 0
  if (need && !poll) poll = setInterval(checkAuto, 2000)
  if (!need && poll) {
    clearInterval(poll)
    poll = null
    autoPaused = null
  }
}

function checkAuto() {
  const d = load()
  // Explorer restarted: the desktop host is gone, re-attach everything.
  if (desktop && [...hosts.values()].some((h) => !h.win.isDestroyed() && !isAttached(h.win, desktop!))) {
    desktop = findDesktopHost()
    if (desktop) {
      for (const h of hosts.values()) {
        const disp = displayById(h.displayId)
        if (!h.win.isDestroyed() && disp) attachToDesktop(h.win, desktop, disp)
      }
    }
  }
  const next: WallpaperState['autoPaused'] =
    d.pauseOnBattery && powerMonitor.isOnBatteryPower() ? 'battery' : d.pauseOnFullscreen && foregroundIsFullscreen() ? 'fullscreen' : null
  if (next !== autoPaused) {
    autoPaused = next
    notify()
  }
}

/* ---------------- library ---------------- */

function newItem(partial: Omit<WallpaperItem, 'id' | 'props' | 'createdAt'>): WallpaperItem {
  return { id: randomUUID(), props: { ...DEFAULT_PROPS }, createdAt: Date.now(), ...partial }
}

function imagesIn(dir: string) {
  return readdirSync(dir)
    .filter((f) => IMAGE_EXT.has(extname(f).toLowerCase()))
    .sort((a, b) => a.localeCompare(b, 'zh'))
    .map((f) => join(dir, f))
}

const stem = (p: string) => basename(p, extname(p))

export async function addWallpapers(kind: 'files' | 'folder' | 'url', url?: string): Promise<WallpaperItem[]> {
  const added: WallpaperItem[] = []
  if (kind === 'url') {
    if (!url || !/^https?:\/\/[^\s]+$/i.test(url)) throw new Error('请输入以 http:// 或 https:// 开头的网址')
    added.push(newItem({ name: new URL(url).hostname, type: 'web', source: url }))
  } else if (kind === 'folder') {
    const res = await dialog.showOpenDialog({ title: '选择图片文件夹或网页壁纸文件夹', properties: ['openDirectory'] })
    if (res.canceled || !res.filePaths[0]) return []
    const dir = res.filePaths[0]
    const index = ['index.html', 'index.htm'].map((f) => join(dir, f)).find(existsSync)
    if (index) added.push(newItem({ name: basename(dir), type: 'web', source: index }))
    else {
      const images = imagesIn(dir)
      if (!images.length) throw new Error('该文件夹里没有图片，也没有 index.html')
      added.push(newItem({ name: basename(dir), type: 'image', source: dir, images }))
    }
  } else {
    const res = await dialog.showOpenDialog({
      title: '添加壁纸',
      properties: ['openFile', 'multiSelections'],
      filters: [
        { name: '壁纸文件', extensions: ['mp4', 'webm', 'mkv', 'mov', 'm4v', 'html', 'htm', 'jpg', 'jpeg', 'png', 'webp', 'bmp', 'gif', 'avif'] },
        { name: '视频', extensions: ['mp4', 'webm', 'mkv', 'mov', 'm4v'] },
        { name: '网页', extensions: ['html', 'htm'] },
        { name: '图片', extensions: ['jpg', 'jpeg', 'png', 'webp', 'bmp', 'gif', 'avif'] }
      ]
    })
    if (res.canceled) return []
    const images: string[] = []
    for (const p of res.filePaths) {
      const ext = extname(p).toLowerCase()
      if (VIDEO_EXT.has(ext)) added.push(newItem({ name: stem(p), type: 'video', source: p }))
      else if (WEB_EXT.has(ext)) added.push(newItem({ name: stem(p), type: 'web', source: p }))
      else if (IMAGE_EXT.has(ext)) images.push(p)
    }
    if (images.length) {
      const name = images.length === 1 ? stem(images[0]) : `${basename(dirname(images[0]))} · ${images.length} 张`
      added.push(newItem({ name, type: 'image', source: dirname(images[0]), images }))
    }
  }
  const d = load()
  d.items.push(...added)
  save()
  notify()
  return added
}

export function removeWallpaper(id: string) {
  const d = load()
  const item = getWallpaper(id)
  if (!item || item.builtin) return
  d.items = d.items.filter((i) => i.id !== id)
  for (const [k, v] of Object.entries(d.assign)) if (v === id) delete d.assign[k]
  save()
  sync()
  notify()
}

export function updateWallpaper(id: string, patch: { name?: string; props?: Partial<WallpaperProps> }) {
  const item = getWallpaper(id)
  if (!item) return
  if (typeof patch.name === 'string' && patch.name.trim() && !item.builtin) item.name = patch.name.trim().slice(0, 80)
  if (patch.props) {
    const p = patch.props
    if (p.fit && ['cover', 'contain', 'fill', 'center'].includes(p.fit)) item.props.fit = p.fit
    if (typeof p.volume === 'number' && Number.isFinite(p.volume)) item.props.volume = Math.min(100, Math.max(0, p.volume))
    if (typeof p.muted === 'boolean') item.props.muted = p.muted
    if (typeof p.speed === 'number' && Number.isFinite(p.speed)) item.props.speed = Math.min(4, Math.max(0.25, p.speed))
    if (typeof p.interval === 'number' && Number.isFinite(p.interval)) item.props.interval = Math.min(1440, Math.max(1, p.interval))
  }
  save()
  notify()
}

export function applyWallpaper(displayId: number, id: string | null) {
  const d = load()
  if (id && !getWallpaper(id)) return
  if (id) d.assign[String(displayId)] = id
  else delete d.assign[String(displayId)]
  save()
  sync()
  notify()
}

export function setWallpaperOptions(patch: Partial<Pick<WallpaperState, 'paused' | 'pauseOnFullscreen' | 'pauseOnBattery'>>) {
  const d = load()
  for (const k of ['paused', 'pauseOnFullscreen', 'pauseOnBattery'] as const) if (typeof patch[k] === 'boolean') d[k] = patch[k]!
  save()
  checkAuto()
  notify()
}

/** Resolves a suxin://wp/<id>/<rest> request to a local file, or null. Paths can't escape the wallpaper's folder. */
export function resolveWallpaperFile(id: string, rest: string): string | null {
  const item = getWallpaper(id)
  if (!item) return null
  if (item.type === 'video') return item.source
  if (item.type === 'image') {
    const i = Number(rest)
    return Number.isInteger(i) && item.images?.[i] ? item.images[i] : null
  }
  if (/^https?:/i.test(item.source)) return null
  const root = dirname(item.source)
  const target = join(root, rest || basename(item.source))
  const rel = relative(root, target)
  if (!rel || rel.startsWith('..') || isAbsolute(rel)) return null
  return existsSync(target) && statSync(target).isFile() ? target : null
}

/* ---------------- lifecycle ---------------- */

export function initWallpapers() {
  load()
  const resync = () => setTimeout(sync, 500)
  screen.on('display-added', resync)
  screen.on('display-removed', resync)
  screen.on('display-metrics-changed', resync)
  powerMonitor.on('on-battery', checkAuto)
  powerMonitor.on('on-ac', checkAuto)
  sync()

  ipcMain.handle('wp:get', () => getWallpaperState())
  ipcMain.handle('wp:add', (_e, kind: string, url?: string) => {
    if (!['files', 'folder', 'url'].includes(kind)) return []
    return addWallpapers(kind as 'files', typeof url === 'string' ? url.trim() : undefined)
  })
  ipcMain.handle('wp:remove', (_e, id: string) => removeWallpaper(String(id)))
  ipcMain.handle('wp:update', (_e, id: string, patch) => updateWallpaper(String(id), patch ?? {}))
  ipcMain.handle('wp:apply', (_e, displayId: number, id: string | null) => applyWallpaper(Number(displayId), id === null ? null : String(id)))
  ipcMain.handle('wp:options', (_e, patch) => setWallpaperOptions(patch ?? {}))
  ipcMain.handle('wp:config', (e) => getHostConfig(e.sender))
}

export function shutdownWallpapers() {
  if (poll) clearInterval(poll)
  const had = hosts.size > 0
  for (const h of hosts.values()) if (!h.win.isDestroyed()) h.win.destroy()
  hosts.clear()
  if (had) refreshSystemWallpaper()
}
