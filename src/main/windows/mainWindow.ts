import { BrowserWindow, nativeTheme, shell } from 'electron'
import { createAppIcon } from '../icon'
import { getSettings } from '../store'
import { getAccentColor, loadPage, secureWebPrefs } from './common'

let mainWindow: BrowserWindow | null = null
let quitting = false

export function markQuitting() {
  quitting = true
}

const overlayColors = () => ({
  color: '#00000000',
  symbolColor: nativeTheme.shouldUseDarkColors ? '#ffffff' : '#1a1a1a',
  height: 52
})

export function createMainWindow(): BrowserWindow {
  mainWindow = new BrowserWindow({
    width: 1240,
    height: 800,
    minWidth: 960,
    minHeight: 640,
    show: false,
    title: '素心桌面',
    icon: createAppIcon(64, getAccentColor()),
    backgroundColor: '#00000000',
    // Acrylic lets the desktop show through blurred: the sidebar is the frosted glass, the content area paints over it.
    backgroundMaterial: 'acrylic',
    titleBarStyle: 'hidden',
    titleBarOverlay: overlayColors(),
    // The music player lives in this renderer and must keep running while the window is hidden in the tray.
    webPreferences: { ...secureWebPrefs, backgroundThrottling: false }
  })

  mainWindow.once('ready-to-show', () => mainWindow?.show())

  mainWindow.on('close', (e) => {
    if (!quitting && getSettings().closeToTray) {
      e.preventDefault()
      mainWindow?.hide()
    }
  })
  mainWindow.on('closed', () => (mainWindow = null))

  // Open external links in the default browser, never inside the app.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) shell.openExternal(url)
    return { action: 'deny' }
  })

  loadPage(mainWindow, 'index')
  return mainWindow
}

export function getMainWindow() {
  return mainWindow
}

export function refreshTitleBarOverlay() {
  mainWindow?.setTitleBarOverlay(overlayColors())
}

export function showMainWindow(path?: string) {
  const win = mainWindow ?? createMainWindow()
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
  if (path) {
    const send = () => win.webContents.send('navigate', path)
    if (win.webContents.isLoading()) win.webContents.once('did-finish-load', send)
    else send()
  }
}
