import { BrowserWindow, screen, type Display } from 'electron'
import type { CaptureFinish, CaptureFrame, CaptureMode } from '@shared/ipc-types'
import { grabDisplays } from '../modules/capture/grab'
import { disableWindowTransitions } from '../modules/capture/win32'
import { deliverCapture } from '../modules/capture/output'
import { startRegionRecording } from '../modules/record/recorder'
import { loadPage, secureWebPrefs } from './common'

interface Pooled {
  win: BrowserWindow
  display: Display
  loaded: boolean
}

interface ActiveOverlay {
  win: BrowserWindow
  display: Display
  frame: CaptureFrame
  mode: CaptureMode
  active: boolean
}

/** Pre-warmed hidden overlay windows keyed by display.id for instant startup. */
const pool = new Map<number, Pooled>()
/** Active capture overlays keyed by webContents.id. */
const overlays = new Map<number, ActiveOverlay>()
let busy = false

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

function ensurePooled(display: Display): Pooled {
  const existing = pool.get(display.id)
  if (existing && !existing.win.isDestroyed()) {
    existing.display = display
    existing.win.setBounds(display.bounds)
    return existing
  }
  const win = new BrowserWindow({
    ...display.bounds,
    frame: false,
    transparent: false,
    backgroundColor: '#000000',
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    hasShadow: false,
    alwaysOnTop: true,
    enableLargerThanScreen: true,
    show: false,
    webPreferences: secureWebPrefs
  })
  win.setAlwaysOnTop(true, 'screen-saver')
  win.setBounds(display.bounds)
  disableWindowTransitions(win.getNativeWindowHandle())
  const entry: Pooled = { win, display, loaded: false }
  pool.set(display.id, entry)
  const wcId = win.webContents.id
  win.webContents.once('did-finish-load', () => {
    entry.loaded = true
  })
  win.on('closed', () => {
    if (pool.get(display.id) === entry) pool.delete(display.id)
    overlays.delete(wcId)
  })
  loadPage(win, 'overlay')
  return entry
}

/** Pre-creates hidden overlay windows after app startup so the first capture is fast. */
export function warmOverlays() {
  for (const d of screen.getAllDisplays()) ensurePooled(d)
}

export function shutdownOverlays() {
  for (const { win } of [...pool.values()]) if (!win.isDestroyed()) win.destroy()
  pool.clear()
  overlays.clear()
}

/**
 * Freezes all displays using native BitBlt, then pushes the frozen frame into pre-warmed
 * overlay windows. The overlay stays hidden until its renderer paints the frame (capture:ready).
 */
export async function openCaptureOverlay(mode: CaptureMode, delayMs = 0) {
  if (busy || overlays.size) return
  busy = true
  try {
    if (delayMs > 0) await sleep(delayMs)
    const frames = await grabDisplays()
    const activeDisplay = screen.getDisplayNearestPoint(screen.getCursorScreenPoint())

    for (const f of frames.values()) {
      const pooled = ensurePooled(f.display)
      const capFrame: CaptureFrame = {
        width: f.width,
        height: f.height,
        scale: f.display.scaleFactor,
        data: f.bitmap,
        windows: f.windows
      }
      const isActive = f.display.id === activeDisplay.id
      const id = pooled.win.webContents.id
      overlays.set(id, { win: pooled.win, display: f.display, frame: capFrame, mode, active: isActive })

      if (pooled.loaded) {
        pooled.win.webContents.send('capture-start', { mode, active: isActive, frame: capFrame })
      }
      // Fallback in case the renderer never reports ready.
      setTimeout(() => showOverlay(id), 1500)
    }
  } catch (err) {
    console.error('[capture] failed to start', err)
    closeCaptureOverlay()
  } finally {
    busy = false
  }
}

export function showOverlay(webContentsId: number) {
  const o = overlays.get(webContentsId)
  if (!o || o.win.isDestroyed() || o.win.isVisible()) return
  const b = o.win.getBounds()
  const d = o.display.bounds
  if (b.x !== d.x || b.y !== d.y || b.width !== d.width || b.height !== d.height) o.win.setBounds(d)
  o.win.show()
  if (screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).id === o.display.id) o.win.focus()
}

export function getOverlayFrame(webContentsId: number): (CaptureFrame & { mode?: CaptureMode; active?: boolean }) | null {
  const o = overlays.get(webContentsId)
  if (!o) return null
  return { ...o.frame, mode: o.mode, active: o.active }
}

export function closeCaptureOverlay() {
  for (const { win } of [...overlays.values()]) {
    if (!win.isDestroyed()) {
      win.hide()
      win.webContents.send('capture-reset', null)
    }
  }
  overlays.clear()
}

export async function finishCapture(webContentsId: number, result: CaptureFinish) {
  const o = overlays.get(webContentsId)
  if (!o) return
  const b = o.display.bounds
  if (result.action === 'record') {
    closeCaptureOverlay()
    return startRegionRecording(o.display, result.rect)
  }
  const screenRect = { x: b.x + result.rect.x, y: b.y + result.rect.y, width: result.rect.width, height: result.rect.height }
  closeCaptureOverlay()
  await deliverCapture(result.action, Buffer.from(result.png), screenRect)
}
