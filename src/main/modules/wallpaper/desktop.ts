import koffi from 'koffi'
import { screen, type BrowserWindow, type Display } from 'electron'

const SMTO_NORMAL = 0
const SWP_NOACTIVATE = 0x0010
const SWP_NOZORDER = 0x0004
const SWP_SHOWWINDOW = 0x0040
const SWP_FRAMECHANGED = 0x0020
const GWL_STYLE = -16
const WS_CHILD = 0x40000000
const WS_POPUP = 0x80000000
const SM_XVIRTUALSCREEN = 76
const SM_YVIRTUALSCREEN = 77
const SPI_GETDESKWALLPAPER = 0x0073
const SPI_SETDESKWALLPAPER = 0x0014
const SPIF_UPDATEINIFILE = 0x01
const SPIF_SENDCHANGE = 0x02

type Api = ReturnType<typeof load>
let api: Api | null | undefined

function load() {
  const user32 = koffi.load('user32.dll')
  const RECT = koffi.struct('SUXIN_WRECT', { left: 'long', top: 'long', right: 'long', bottom: 'long' })
  return {
    FindWindowW: user32.func('FindWindowW', 'intptr_t', ['str16', 'str16']),
    FindWindowExW: user32.func('FindWindowExW', 'intptr_t', ['intptr_t', 'intptr_t', 'str16', 'str16']),
    SendMessageTimeoutW: user32.func('SendMessageTimeoutW', 'intptr_t', ['intptr_t', 'uint32', 'uintptr_t', 'intptr_t', 'uint32', 'uint32', koffi.out(koffi.pointer('uintptr_t'))]),
    SetParent: user32.func('SetParent', 'intptr_t', ['intptr_t', 'intptr_t']),
    GetWindowLongPtrW: user32.func('GetWindowLongPtrW', 'intptr_t', ['intptr_t', 'int']),
    SetWindowLongPtrW: user32.func('SetWindowLongPtrW', 'intptr_t', ['intptr_t', 'int', 'intptr_t']),
    GetParent: user32.func('GetParent', 'intptr_t', ['intptr_t']),
    IsWindow: user32.func('IsWindow', 'bool', ['intptr_t']),
    SetWindowPos: user32.func('SetWindowPos', 'bool', ['intptr_t', 'intptr_t', 'int', 'int', 'int', 'int', 'uint32']),
    GetSystemMetrics: user32.func('GetSystemMetrics', 'int', ['int']),
    GetForegroundWindow: user32.func('GetForegroundWindow', 'intptr_t', []),
    GetWindowRect: user32.func('GetWindowRect', 'bool', ['intptr_t', koffi.out(koffi.pointer(RECT))]),
    GetClassNameW: user32.func('GetClassNameW', 'int', ['intptr_t', 'void *', 'int']),
    GetWindowThreadProcessId: user32.func('GetWindowThreadProcessId', 'uint32', ['intptr_t', koffi.out(koffi.pointer('uint32'))]),
    SystemParametersInfoW: user32.func('SystemParametersInfoW', 'bool', ['uint32', 'uint32', 'void *', 'uint32'])
  }
}

function win32(): Api | null {
  if (api === undefined) {
    try {
      api = process.platform === 'win32' ? load() : null
    } catch (err) {
      console.error('[wallpaper] Win32 APIs unavailable', err)
      api = null
    }
  }
  return api
}

export interface DesktopHost {
  /** Window the wallpaper windows become children of. */
  parent: number
  /** 24H2+: wallpapers sit inside Progman directly below the icon view. */
  insertAfter: number
}

const toNum = (v: unknown) => Number(v)

/**
 * Finds (and if needed spawns) the window that sits between the desktop icons and the
 * system wallpaper. Message 0x052C asks Progman to create it.
 *  - Windows 11 24H2 and later: a WorkerW child of Progman; we parent to Progman and insert below SHELLDLL_DefView.
 *  - Earlier builds: a top-level WorkerW right after the one hosting SHELLDLL_DefView.
 */
export function findDesktopHost(): DesktopHost | null {
  const a = win32()
  if (!a) return null
  const progman = toNum(a.FindWindowW('Progman', null))
  if (!progman) return null
  const out = [0]
  a.SendMessageTimeoutW(progman, 0x052c, 0xd, 0x1, SMTO_NORMAL, 1000, out)
  a.SendMessageTimeoutW(progman, 0x052c, 0, 0, SMTO_NORMAL, 1000, out)

  const childWorker = toNum(a.FindWindowExW(progman, 0, 'WorkerW', null))
  const defViewInProgman = toNum(a.FindWindowExW(progman, 0, 'SHELLDLL_DefView', null))
  if (childWorker && defViewInProgman) return { parent: progman, insertAfter: defViewInProgman }

  let w = 0
  for (let guard = 0; guard < 500; guard++) {
    w = toNum(a.FindWindowExW(0, w, 'WorkerW', null))
    if (!w) break
    if (toNum(a.FindWindowExW(w, 0, 'SHELLDLL_DefView', null))) {
      const behind = toNum(a.FindWindowExW(0, w, 'WorkerW', null))
      if (behind) return { parent: behind, insertAfter: 0 }
    }
  }
  // Icons live directly in Progman and no separate WorkerW exists: still place below the icons.
  if (defViewInProgman) return { parent: progman, insertAfter: defViewInProgman }
  return null
}

export function hwndOf(win: BrowserWindow): number {
  const buf = win.getNativeWindowHandle()
  return buf.length >= 8 ? Number(buf.readBigUInt64LE(0)) : buf.readUInt32LE(0)
}

/** Physical-pixel rect of a display, relative to the virtual screen (= the desktop host's client area). */
function hostRect(display: Display) {
  const a = win32()!
  const r = screen.dipToScreenRect(null, display.bounds)
  return {
    x: r.x - a.GetSystemMetrics(SM_XVIRTUALSCREEN),
    y: r.y - a.GetSystemMetrics(SM_YVIRTUALSCREEN),
    width: r.width,
    height: r.height
  }
}

export function attachToDesktop(win: BrowserWindow, host: DesktopHost, display: Display) {
  const a = win32()
  if (!a) return false
  const hwnd = hwndOf(win)
  // As a WS_POPUP Chromium keeps clamping the window to the work area (leaving the taskbar strip
  // uncovered); a real child window of the desktop host can span the whole monitor.
  const style = Number(a.GetWindowLongPtrW(hwnd, GWL_STYLE)) >>> 0
  const next = ((style & ~WS_POPUP) | WS_CHILD) >>> 0
  a.SetWindowLongPtrW(hwnd, GWL_STYLE, next)
  a.SetParent(hwnd, host.parent)
  placeOnDesktop(win, host, display)
  return true
}

export function placeOnDesktop(win: BrowserWindow, host: DesktopHost, display: Display) {
  const a = win32()
  if (!a) return
  const r = hostRect(display)
  const flags = SWP_NOACTIVATE | SWP_SHOWWINDOW | SWP_FRAMECHANGED | (host.insertAfter ? 0 : SWP_NOZORDER)
  a.SetWindowPos(hwndOf(win), host.insertAfter, r.x, r.y, r.width, r.height, flags)
}

/** True when a host window is still alive and our wallpaper window is still its child. */
export function isAttached(win: BrowserWindow, host: DesktopHost) {
  const a = win32()
  if (!a) return false
  return a.IsWindow(host.parent) && toNum(a.GetParent(hwndOf(win))) === host.parent
}

export function isDesktopHostValid(host: DesktopHost) {
  const a = win32()
  return !!a && a.IsWindow(host.parent)
}

const SHELL_CLASSES = new Set(['Progman', 'WorkerW', 'Shell_TrayWnd', 'Shell_SecondaryTrayWnd', 'Windows.UI.Core.CoreWindow', 'XamlExplorerHostIslandWindow'])

/** Whether the foreground window of another app covers a whole display (games, video players, presentations). */
export function foregroundIsFullscreen(): boolean {
  const a = win32()
  if (!a) return false
  const fg = toNum(a.GetForegroundWindow())
  if (!fg) return false
  const pid = [0]
  a.GetWindowThreadProcessId(fg, pid)
  if (pid[0] === process.pid) return false
  const buf = Buffer.alloc(512)
  const len = a.GetClassNameW(fg, buf, 256)
  if (SHELL_CLASSES.has(buf.toString('utf16le', 0, Math.max(0, len) * 2))) return false
  const r = { left: 0, top: 0, right: 0, bottom: 0 }
  if (!a.GetWindowRect(fg, r)) return false
  return screen.getAllDisplays().some((d) => {
    const p = screen.dipToScreenRect(null, d.bounds)
    return r.left <= p.x && r.top <= p.y && r.right >= p.x + p.width && r.bottom >= p.y + p.height
  })
}

/** Re-applies the current system wallpaper so the desktop repaints after our windows are gone. */
export function refreshSystemWallpaper() {
  const a = win32()
  if (!a) return
  const buf = Buffer.alloc(1040)
  if (!a.SystemParametersInfoW(SPI_GETDESKWALLPAPER, 520, buf, 0)) return
  let end = 0
  while (end < buf.length - 1 && (buf[end] || buf[end + 1])) end += 2
  const path = buf.toString('utf16le', 0, end)
  const pathBuf = Buffer.from(path + '\0', 'utf16le')
  a.SystemParametersInfoW(SPI_SETDESKWALLPAPER, 0, pathBuf, SPIF_UPDATEINIFILE | SPIF_SENDCHANGE)
}
