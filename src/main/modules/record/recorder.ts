import { BrowserWindow, desktopCapturer, ipcMain, Notification, screen, session, shell, type DesktopCapturerSource, type Display } from 'electron'
import { createWriteStream, mkdirSync, rmSync, type WriteStream } from 'node:fs'
import { join } from 'node:path'
import type { Rect, RecordPhase, RecordSession, RecordStatus, RecordTarget, WindowSource } from '@shared/ipc-types'
import { getSettings } from '../../store'
import { addVideo } from '../capture/history'
import { broadcast, loadPage, secureWebPrefs } from '../../windows/common'
import { getMainWindow } from '../../windows/mainWindow'

interface Active {
  label: string
  source: DesktopCapturerSource
  crop: Rect | null
  /** Screen area to outline (DIP), null for window recordings. */
  frameBounds: Rect | null
  display: Display
  bar: BrowserWindow | null
  frame: BrowserWindow | null
  file: WriteStream | null
  path: string | null
  restoreMain: boolean
  phase: RecordPhase
}

let active: Active | null = null
let onStatus: ((s: RecordStatus) => void) | null = null

const stamp = (d = new Date()) => {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`
}

export function isRecording() {
  return !!active
}

export function getRecordStatus(): RecordStatus {
  return active ? { phase: active.phase, label: active.label } : { phase: 'idle' }
}

/** Lets the tray rebuild its menu when recording starts/stops. */
export function onRecordStatus(fn: (s: RecordStatus) => void) {
  onStatus = fn
}

function setStatus(status: RecordStatus) {
  broadcast('record-status', status)
  onStatus?.(status)
}

export async function listWindowSources(): Promise<WindowSource[]> {
  const sources = await desktopCapturer.getSources({ types: ['window'], thumbnailSize: { width: 320, height: 180 }, fetchWindowIcons: false })
  return sources
    .filter((s) => s.name && !s.name.startsWith('素心') && !s.thumbnail.isEmpty())
    .map((s) => ({ id: s.id, name: s.name, thumbnail: s.thumbnail.toDataURL() }))
}

async function screenSource(display: Display) {
  const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 0, height: 0 } })
  const index = screen.getAllDisplays().findIndex((d) => d.id === display.id)
  return sources.find((s) => s.display_id === String(display.id)) ?? sources[index] ?? sources[0]
}

/** Entry point for the page, tray and hotkey. Region recordings go through the selection overlay first. */
export async function startRecording(target: RecordTarget, openRegionPicker: () => void) {
  if (active) return
  try {
    if (target.kind === 'region') return openRegionPicker()
    if (target.kind === 'window') {
      const sources = await desktopCapturer.getSources({ types: ['window'], thumbnailSize: { width: 0, height: 0 } })
      const source = sources.find((s) => s.id === target.sourceId)
      if (!source) throw new Error('窗口已关闭')
      const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
      return begin({ label: `窗口 · ${target.name}`, source, crop: null, frameBounds: null, display })
    }
    const display = screen.getAllDisplays().find((d) => d.id === target.displayId) ?? screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
    const source = await screenSource(display)
    begin({ label: `全屏 · ${display.label || '显示器'}`, source, crop: null, frameBounds: display.bounds, display })
  } catch (err) {
    fail(err instanceof Error ? err.message : String(err))
  }
}

/** Called by the selection overlay. `rect` is DIP relative to the display. */
export async function startRegionRecording(display: Display, rect: Rect, restoreMain = false) {
  if (active) return
  const b = display.bounds
  const source = await screenSource(display)
  begin({
    label: `区域 · ${Math.round(rect.width * display.scaleFactor)}×${Math.round(rect.height * display.scaleFactor)}`,
    source,
    // fractions of the captured screen, so the recorder can map them onto whatever resolution it gets
    crop: { x: rect.x / b.width, y: rect.y / b.height, width: rect.width / b.width, height: rect.height / b.height },
    frameBounds: { x: b.x + rect.x, y: b.y + rect.y, width: rect.width, height: rect.height },
    display,
    restoreMain
  })
}

function begin(opts: { label: string; source: DesktopCapturerSource; crop: Rect | null; frameBounds: Rect | null; display: Display; restoreMain?: boolean }) {
  const main = getMainWindow()
  let restoreMain = opts.restoreMain
  if (restoreMain === undefined) {
    restoreMain = !!main?.isVisible() && !main.isMinimized()
    if (restoreMain) main?.hide() // keep the app itself out of the recording
  }
  active = { ...opts, restoreMain, bar: null, frame: null, file: null, path: null, phase: 'countdown' }

  if (opts.frameBounds) {
    const pad = 4
    const f = opts.frameBounds
    const frame = new BrowserWindow({
      x: Math.round(f.x - pad),
      y: Math.round(f.y - pad),
      width: Math.round(f.width + pad * 2),
      height: Math.round(f.height + pad * 2),
      frame: false,
      transparent: true,
      resizable: false,
      focusable: false,
      skipTaskbar: true,
      hasShadow: false,
      alwaysOnTop: true,
      enableLargerThanScreen: true,
      show: false,
      webPreferences: secureWebPrefs
    })
    frame.setIgnoreMouseEvents(true)
    frame.setAlwaysOnTop(true, 'screen-saver')
    // Excluded from capture (WDA_EXCLUDEFROMCAPTURE), so the outline never appears in the video.
    frame.setContentProtection(true)
    loadPage(frame, 'recorder', { view: 'frame' })
    frame.once('ready-to-show', () => frame.showInactive())
    active.frame = frame
  }

  const wa = opts.display.workArea
  const barW = 440
  const barH = 56
  const bar = new BrowserWindow({
    x: Math.round(wa.x + (wa.width - barW) / 2),
    y: wa.y + 14,
    width: barW,
    height: barH,
    frame: false,
    transparent: true,
    resizable: false,
    maximizable: false,
    minimizable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    show: false,
    webPreferences: { ...secureWebPrefs, backgroundThrottling: false }
  })
  bar.setAlwaysOnTop(true, 'screen-saver')
  bar.setContentProtection(true)
  loadPage(bar, 'recorder', { view: 'bar' })
  bar.once('ready-to-show', () => bar.showInactive())
  bar.on('closed', () => {
    // Closed from outside (e.g. Alt+F4) while still recording: treat as cancel.
    if (active?.bar === bar) fail('录制窗口被关闭', true)
  })
  active.bar = bar
  setStatus({ phase: 'countdown', label: opts.label })
}

function teardown() {
  const a = active
  active = null
  if (!a) return
  a.file?.destroy()
  for (const w of [a.bar, a.frame]) if (w && !w.isDestroyed()) w.destroy()
  if (a.restoreMain) getMainWindow()?.show()
}

function fail(message: string, silent = false) {
  const path = active?.path
  teardown()
  if (path) rmSync(path, { force: true })
  setStatus({ phase: 'idle', error: silent ? undefined : message })
  if (!silent) new Notification({ title: '录屏失败', body: message }).show()
}

export function recordCommand(cmd: string) {
  if (!active?.bar || active.bar.isDestroyed()) return
  if (!['stop', 'cancel', 'pause', 'resume', 'toggleMic'].includes(cmd)) return
  active.bar.webContents.send('record-command', cmd)
}

export function stopRecording() {
  recordCommand('stop')
}

const fromBar = (e: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent) => !!active?.bar && !active.bar.isDestroyed() && e.sender === active.bar.webContents

export function registerRecordIpc() {
  // getDisplayMedia() in the recorder window resolves to the source chosen in main, never a picker.
  session.defaultSession.setDisplayMediaRequestHandler(
    (request, callback) => {
      if (!active || !active.bar || request.frame?.processId !== active.bar.webContents.getProcessId()) return callback({})
      const wantAudio = getSettings().record.systemAudio && request.audioRequested
      callback(wantAudio ? { video: active.source, audio: 'loopback' } : { video: active.source })
    },
    { useSystemPicker: false }
  )

  ipcMain.handle('rec:session', (e): RecordSession | null => {
    if (!fromBar(e)) return null
    const d = active!.display
    return {
      label: active!.label,
      settings: getSettings().record,
      crop: active!.crop,
      sourceId: active!.source.id,
      maxWidth: Math.round(d.bounds.width * d.scaleFactor),
      maxHeight: Math.round(d.bounds.height * d.scaleFactor)
    }
  })

  ipcMain.handle('rec:begin', (e, mime: string) => {
    if (!fromBar(e) || active!.file) return false
    const ext = /mp4/i.test(String(mime)) ? 'mp4' : 'webm'
    const dir = getSettings().recordDir
    mkdirSync(dir, { recursive: true })
    active!.path = join(dir, `素心录屏_${stamp()}.${ext}`)
    active!.file = createWriteStream(active!.path)
    active!.file.on('error', (err) => fail(`写入失败：${err.message}`))
    return true
  })

  ipcMain.on('rec:chunk', (e, data: Uint8Array) => {
    if (fromBar(e) && active?.file && data instanceof Uint8Array) active.file.write(Buffer.from(data))
  })

  ipcMain.on('rec:phase', (e, phase: RecordPhase) => {
    if (!fromBar(e) || !['countdown', 'recording', 'paused', 'saving'].includes(phase)) return
    active!.phase = phase
    setStatus({ phase, label: active!.label })
  })

  ipcMain.on('rec:failed', (e, message: string) => {
    if (!fromBar(e)) return
    if (message === '__cancel__') fail('', true)
    else fail(String(message).slice(0, 300))
  })

  ipcMain.handle('rec:end', async (e, info: { durationMs: number; width: number; height: number; thumb: Uint8Array | null }) => {
    if (!fromBar(e) || !active?.file || !active.path) return
    const { file, path } = active
    active.file = null
    await new Promise<void>((resolve) => file.end(resolve))
    const thumb = info.thumb instanceof Uint8Array ? Buffer.from(info.thumb) : null
    const item = addVideo(path, { width: Number(info.width) || 0, height: Number(info.height) || 0, durationMs: Number(info.durationMs) || 0 }, thumb)
    teardown()
    setStatus({ phase: 'idle' })
    const n = new Notification({ title: '录屏已保存', body: `${item.name}（点击打开所在文件夹）` })
    n.on('click', () => shell.showItemInFolder(path))
    n.show()
  })

  ipcMain.handle('record:sources', () => listWindowSources())
  ipcMain.handle('record:status', () => getRecordStatus())
  ipcMain.on('record:command', (_e, cmd: string) => recordCommand(cmd))
}
