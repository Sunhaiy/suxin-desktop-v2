import { BrowserWindow, ipcMain, Menu, Notification, screen, type NativeImage } from 'electron'
import { copyImage } from './clipboard'
import type { PinImage, Rect } from '@shared/ipc-types'
import { loadPage, secureWebPrefs } from '../../windows/common'
import { ocrImage, translateText } from './ocr'
import { saveAsDialog } from './output'

interface Pin {
  win: BrowserWindow
  image: NativeImage
  base: { width: number; height: number }
  zoom: number
}

const pins = new Map<number, Pin>()
const MIN_ZOOM = 0.1
const MAX_ZOOM = 5

/**
 * Shows an image in a small always-on-top window. `rect` is where it should appear in
 * screen DIP; by default it opens at 1:1 physical size centred on the cursor's display.
 */
export function openPin(image: NativeImage, rect?: Rect) {
  const size = image.getSize()
  let bounds: Rect
  if (rect) bounds = rect
  else {
    const d = screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
    const w = Math.min(size.width / d.scaleFactor, d.workArea.width * 0.8)
    const h = (w * size.height) / size.width
    bounds = { x: d.workArea.x + (d.workArea.width - w) / 2, y: d.workArea.y + (d.workArea.height - h) / 2, width: w, height: h }
  }
  bounds = { x: Math.round(bounds.x), y: Math.round(bounds.y), width: Math.max(16, Math.round(bounds.width)), height: Math.max(16, Math.round(bounds.height)) }

  const win = new BrowserWindow({
    ...bounds,
    frame: false,
    resizable: false,
    maximizable: false,
    minimizable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    hasShadow: true,
    // A pin taken over the taskbar must keep its exact size and position.
    enableLargerThanScreen: true,
    show: false,
    title: '钉图',
    webPreferences: secureWebPrefs
  })
  win.setAlwaysOnTop(true, 'floating')
  const id = win.webContents.id
  pins.set(id, { win, image, base: { width: bounds.width, height: bounds.height }, zoom: 1 })
  win.on('closed', () => pins.delete(id))
  win.once('ready-to-show', () => {
    win.setBounds(bounds)
    win.show()
  })
  loadPage(win, 'pin')
}

function pinFor(sender: Electron.WebContents) {
  return pins.get(sender.id)
}

function applyZoom(pin: Pin, zoom: number, anchorX: number, anchorY: number) {
  const next = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom))
  const b = pin.win.getBounds()
  const ratio = next / pin.zoom
  pin.zoom = next
  pin.win.setBounds({
    x: Math.round(b.x + anchorX - anchorX * ratio),
    y: Math.round(b.y + anchorY - anchorY * ratio),
    width: Math.max(16, Math.round(pin.base.width * next)),
    height: Math.max(16, Math.round(pin.base.height * next))
  })
}

export function registerPinIpc() {
  ipcMain.handle('pin:image', (e): PinImage | null => {
    const pin = pinFor(e.sender)
    if (!pin) return null
    const { width, height } = pin.image.getSize()
    return { png: pin.image.toPNG(), width, height }
  })
  ipcMain.on('pin:move', (e, x: number, y: number) => {
    const pin = pinFor(e.sender)
    if (pin && Number.isFinite(x) && Number.isFinite(y)) pin.win.setPosition(Math.round(x), Math.round(y))
  })
  ipcMain.on('pin:zoom', (e, factor: number, ax: number, ay: number) => {
    const pin = pinFor(e.sender)
    if (pin && Number.isFinite(factor) && factor > 0) applyZoom(pin, pin.zoom * factor, Number(ax) || 0, Number(ay) || 0)
  })
  ipcMain.on('pin:opacity', (e, delta: number) => {
    const pin = pinFor(e.sender)
    if (pin) pin.win.setOpacity(Math.min(1, Math.max(0.2, pin.win.getOpacity() + (Number(delta) || 0))))
  })
  ipcMain.on('pin:close', (e) => {
    const pin = pinFor(e.sender)
    if (pin && !pin.win.isDestroyed()) pin.win.destroy()
  })
  ipcMain.on('pin:menu', (e) => {
    const pin = pinFor(e.sender)
    if (!pin) return
    Menu.buildFromTemplate([
      { label: '复制', click: () => copyImage(pin.image) },
      { label: '另存为…', click: () => saveAsDialog(pin.image) },
      { type: 'separator' },
      {
        label: '识别文字 (OCR)',
        click: async () => {
          try {
            const text = await ocrImage(pin.image.toPNG())
            if (!text) return new Notification({ title: '文字识别', body: '未识别到文字' }).show()
            pin.win.webContents.send('pin-text', { title: '识别文字', text })
          } catch (err) {
            new Notification({ title: '识别失败', body: err instanceof Error ? err.message : String(err) }).show()
          }
        }
      },
      {
        label: '一键翻译',
        click: async () => {
          try {
            const text = await ocrImage(pin.image.toPNG())
            if (!text) return new Notification({ title: '截图翻译', body: '未识别到可翻译的文字' }).show()
            const translated = await translateText(text)
            pin.win.webContents.send('pin-text', { title: '翻译结果', text: translated || text })
          } catch (err) {
            new Notification({ title: '翻译失败', body: err instanceof Error ? err.message : String(err) }).show()
          }
        }
      },
      { type: 'separator' },
      { label: '原始大小', click: () => applyZoom(pin, 1, 0, 0) },
      { label: '不透明度 100%', click: () => pin.win.setOpacity(1) },
      { type: 'separator' },
      { label: '关闭', click: () => !pin.win.isDestroyed() && pin.win.destroy() }
    ]).popup({ window: pin.win })
  })
}
