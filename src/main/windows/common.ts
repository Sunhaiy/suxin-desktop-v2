import { BrowserWindow, nativeTheme, screen, systemPreferences, app } from 'electron'
import { join } from 'node:path'
import type { SystemInfo } from '@shared/ipc-types'
import { getHotkeyFailures } from '../hotkeys'

export const preloadPath = join(__dirname, '../preload/index.js')

export const secureWebPrefs = {
  preload: preloadPath,
  contextIsolation: true,
  nodeIntegration: false,
  sandbox: true
} as const

/** Loads one of the renderer HTML entries, in dev from the Vite server, in prod from disk. */
export function loadPage(win: BrowserWindow, page: 'index' | 'overlay' | 'recorder' | 'pin' | 'wallpaper', query: Record<string, string> = {}) {
  const devUrl = process.env['ELECTRON_RENDERER_URL']
  if (!app.isPackaged && devUrl) {
    const url = new URL(`${devUrl}/${page}.html`)
    for (const [k, v] of Object.entries(query)) url.searchParams.set(k, v)
    return win.loadURL(url.toString())
  }
  return win.loadFile(join(__dirname, `../renderer/${page}.html`), { query })
}

export function getAccentColor(): string {
  try {
    return '#' + systemPreferences.getAccentColor().slice(0, 6)
  } catch {
    return '#0067c0'
  }
}

export function getSystemInfo(): SystemInfo {
  const primaryId = screen.getPrimaryDisplay().id
  return {
    accentColor: getAccentColor(),
    shouldUseDarkColors: nativeTheme.shouldUseDarkColors,
    version: app.getVersion(),
    hotkeyFailures: getHotkeyFailures(),
    displays: screen.getAllDisplays().map((d, i) => ({
      id: d.id,
      label: d.label || `显示器 ${i + 1}`,
      primary: d.id === primaryId,
      bounds: d.bounds,
      scaleFactor: d.scaleFactor
    }))
  }
}

export function broadcast(channel: string, payload: unknown) {
  for (const w of BrowserWindow.getAllWindows()) {
    if (!w.isDestroyed()) w.webContents.send(channel, payload)
  }
}
