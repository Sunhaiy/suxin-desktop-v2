import { BrowserWindow, screen, type Display } from 'electron'
import type { CaptureFinish, CaptureFrame, CaptureMode } from '@shared/ipc-types'
import { grabDisplays, type DisplayFrame } from '../modules/capture/grab'
import { deliverCapture } from '../modules/capture/output'
import { startRegionRecording } from '../modules/record/recorder'
import { getMainWindow } from './mainWindow'
import { loadPage, secureWebPrefs } from './common'

interface Overlay {
  win: BrowserWindow
  display: Display
  frame: DisplayFrame | null
  frameReady: Promise<DisplayFrame | null>
}

/** Keyed by the overlay's webContents id, so IPC from an overlay finds its own display. */
const overlays = new Map<number, Overlay>()
let busy = false
let restoreMain = false

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/**
 * Freezes all displays, then covers each one with an overlay that shows its frozen frame.
 * Overlay windows boot in parallel with the screen grab so startup feels instant, and stay
 * hidden until their renderer has painted the frame (capture:ready).
 */
export async function openCaptureOverlay(mode: CaptureMode, delayMs = 0) {
  if (busy || overlays.size) return
  busy = true
  try {
    const main = getMainWindow()
    restoreMain = !!main?.isVisible() && !main.isMinimized()
    if (restoreMain) main!.hide()

    const displays = screen.getAllDisplays()
    const active = screen.getDisplayNearestPoint(screen.getCursorScreenPoint())

    // Grab the desktop after DWM finishes hiding the main window, while overlay windows load in parallel.
    const framesPromise = (async () => {
      await sleep(delayMs + (restoreMain ? 120 : 0))
      return grabDisplays()
    })()

    for (const display of displays) {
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
      const id = win.webContents.id
      const frameReady = framesPromise.then((map) => {
        const f = map.get(display.id) ?? null
        const entry = overlays.get(id)
        if (entry) entry.frame = f
        return f
      })
      overlays.set(id, { win, display, frame: null, frameReady })
      win.on('closed', () => overlays.delete(id))
      loadPage(win, 'overlay', { mode, active: String(display.id === active.id) })
      // Fallback in case the renderer never reports ready.
      setTimeout(() => showOverlay(id), 2500)
    }

    await framesPromise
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
  o.win.show()
  o.win.setBounds(o.display.bounds)
  if (screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).id === o.display.id) o.win.focus()
}

export async function getOverlayFrame(webContentsId: number): Promise<CaptureFrame | null> {
  const o = overlays.get(webContentsId)
  if (!o) return null
  const f = o.frame ?? (await o.frameReady)
  if (!f) return null
  const { width, height } = f.image.getSize()
  return {
    width,
    height,
    scale: f.display.scaleFactor,
    data: f.image.toBitmap(),
    windows: f.windows
  }
}

export function closeCaptureOverlay() {
  for (const { win } of [...overlays.values()]) if (!win.isDestroyed()) win.destroy()
  overlays.clear()
  if (restoreMain) getMainWindow()?.show()
  restoreMain = false
}

export async function finishCapture(webContentsId: number, result: CaptureFinish) {
  const o = overlays.get(webContentsId)
  if (!o) return
  const b = o.display.bounds
  if (result.action === 'record') {
    // Keep the main window hidden; the recorder restores it when the recording ends.
    const restore = restoreMain
    restoreMain = false
    closeCaptureOverlay()
    return startRegionRecording(o.display, result.rect, restore)
  }
  const screenRect = { x: b.x + result.rect.x, y: b.y + result.rect.y, width: result.rect.width, height: result.rect.height }
  closeCaptureOverlay()
  await deliverCapture(result.action, Buffer.from(result.png), screenRect)
}
