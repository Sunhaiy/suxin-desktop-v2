import { BrowserWindow, screen } from 'electron'
import type { CaptureFinish, CaptureFrame, CaptureMode } from '@shared/ipc-types'
import { grabDisplays, type DisplayFrame } from '../modules/capture/grab'
import { deliverCapture } from '../modules/capture/output'
import { startRegionRecording } from '../modules/record/recorder'
import { getMainWindow } from './mainWindow'
import { loadPage, secureWebPrefs } from './common'

interface Overlay {
  win: BrowserWindow
  frame: DisplayFrame
}

/** Keyed by the overlay's webContents id, so IPC from an overlay finds its own display. */
const overlays = new Map<number, Overlay>()
let busy = false
let restoreMain = false

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/**
 * Freezes all displays, then covers each one with an overlay that shows its frozen frame.
 * The overlay stays hidden until its renderer has painted the frame (capture:ready),
 * so the user never sees a flash of the live desktop.
 */
export async function openCaptureOverlay(mode: CaptureMode, delayMs = 0) {
  if (busy || overlays.size) return
  busy = true
  try {
    const main = getMainWindow()
    restoreMain = !!main?.isVisible() && !main.isMinimized()
    if (restoreMain) main!.hide()
    // Give DWM time to finish the hide animation before freezing the screen.
    await sleep(delayMs + (restoreMain ? 220 : 0))

    const frames = await grabDisplays()
    const active = screen.getDisplayNearestPoint(screen.getCursorScreenPoint())

    for (const frame of frames.values()) {
      const { display } = frame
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
      overlays.set(id, { win, frame })
      win.on('closed', () => overlays.delete(id))
      loadPage(win, 'overlay', { mode, active: String(display.id === active.id) })
      // Fallback in case the renderer never reports ready.
      setTimeout(() => showOverlay(id), 2000)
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
  o.win.show()
  o.win.setBounds(o.frame.display.bounds)
  if (screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).id === o.frame.display.id) o.win.focus()
}

export function getOverlayFrame(webContentsId: number): CaptureFrame | null {
  const o = overlays.get(webContentsId)
  if (!o) return null
  const { width, height } = o.frame.image.getSize()
  return {
    width,
    height,
    scale: o.frame.display.scaleFactor,
    data: o.frame.image.toBitmap(),
    windows: o.frame.windows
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
  const b = o.frame.display.bounds
  if (result.action === 'record') {
    // Keep the main window hidden; the recorder restores it when the recording ends.
    const restore = restoreMain
    restoreMain = false
    closeCaptureOverlay()
    return startRegionRecording(o.frame.display, result.rect, restore)
  }
  const screenRect = { x: b.x + result.rect.x, y: b.y + result.rect.y, width: result.rect.width, height: result.rect.height }
  closeCaptureOverlay()
  await deliverCapture(result.action, Buffer.from(result.png), screenRect)
}
