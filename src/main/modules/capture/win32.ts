import koffi from 'koffi'

export interface ScreenRect {
  left: number
  top: number
  right: number
  bottom: number
}

const GW_HWNDNEXT = 2
const DWMWA_TRANSITIONS_FORCEDISABLED = 3
const DWMWA_EXTENDED_FRAME_BOUNDS = 9
const DWMWA_CLOAKED = 14
const SRCCOPY = 0x00cc0020
const CAPTUREBLT = 0x40000000
const SKIP_CLASSES = new Set(['Progman', 'WorkerW', 'Windows.UI.Core.CoreWindow'])

type Api = ReturnType<typeof load>
let api: Api | null | undefined

function load() {
  const user32 = koffi.load('user32.dll')
  const dwmapi = koffi.load('dwmapi.dll')
  const gdi32 = koffi.load('gdi32.dll')
  const RECT = koffi.struct('SUXIN_RECT', { left: 'long', top: 'long', right: 'long', bottom: 'long' })
  const BMIH = koffi.struct('SUXIN_BMIH', {
    biSize: 'uint32',
    biWidth: 'long',
    biHeight: 'long',
    biPlanes: 'uint16',
    biBitCount: 'uint16',
    biCompression: 'uint32',
    biSizeImage: 'uint32',
    biXPelsPerMeter: 'long',
    biYPelsPerMeter: 'long',
    biClrUsed: 'uint32',
    biClrImportant: 'uint32'
  })
  const HWND = koffi.pointer('SUXIN_HWND', koffi.opaque())
  return {
    GetTopWindow: user32.func('GetTopWindow', HWND, [HWND]),
    GetWindow: user32.func('GetWindow', HWND, [HWND, 'uint32']),
    IsWindowVisible: user32.func('IsWindowVisible', 'bool', [HWND]),
    IsIconic: user32.func('IsIconic', 'bool', [HWND]),
    GetWindowRect: user32.func('GetWindowRect', 'bool', [HWND, koffi.out(koffi.pointer(RECT))]),
    GetWindowThreadProcessId: user32.func('GetWindowThreadProcessId', 'uint32', [HWND, koffi.out(koffi.pointer('uint32'))]),
    GetClassNameW: user32.func('GetClassNameW', 'int', [HWND, 'void *', 'int']),
    GetDC: user32.func('GetDC', 'intptr_t', ['intptr_t']),
    ReleaseDC: user32.func('ReleaseDC', 'int', ['intptr_t', 'intptr_t']),
    DwmRect: dwmapi.func('DwmGetWindowAttribute', 'long', [HWND, 'uint32', koffi.out(koffi.pointer(RECT)), 'uint32']),
    DwmInt: dwmapi.func('DwmGetWindowAttribute', 'long', [HWND, 'uint32', koffi.out(koffi.pointer('int')), 'uint32']),
    DwmSetInt: dwmapi.func('DwmSetWindowAttribute', 'long', ['intptr_t', 'uint32', 'void *', 'uint32']),
    CreateCompatibleDC: gdi32.func('CreateCompatibleDC', 'intptr_t', ['intptr_t']),
    DeleteDC: gdi32.func('DeleteDC', 'bool', ['intptr_t']),
    CreateCompatibleBitmap: gdi32.func('CreateCompatibleBitmap', 'intptr_t', ['intptr_t', 'int', 'int']),
    SelectObject: gdi32.func('SelectObject', 'intptr_t', ['intptr_t', 'intptr_t']),
    DeleteObject: gdi32.func('DeleteObject', 'bool', ['intptr_t']),
    BitBlt: gdi32.func('BitBlt', 'bool', ['intptr_t', 'int', 'int', 'int', 'int', 'intptr_t', 'int', 'int', 'uint32']),
    GetDIBits: gdi32.func('GetDIBits', 'int', ['intptr_t', 'intptr_t', 'uint32', 'uint32', 'void *', koffi.inout(koffi.pointer(BMIH)), 'uint32'])
  }
}

function getApi(): Api | null {
  if (api === undefined) {
    try {
      api = process.platform === 'win32' ? load() : null
    } catch (err) {
      console.error('[capture] failed to load Win32 APIs, window snapping disabled', err)
      api = null
    }
  }
  return api
}

/**
 * Visible top-level windows of other processes, topmost first, in physical screen pixels.
 * Uses DWM extended frame bounds so the invisible resize borders of Win10/11 windows are excluded.
 */
export function listWindowRects(): ScreenRect[] {
  const a = getApi()
  if (!a) return []
  const out: ScreenRect[] = []
  const pidOut = [0]
  const cloaked = [0]
  let hwnd = a.GetTopWindow(null)
  let guard = 0
  while (hwnd && guard++ < 2000) {
    try {
      if (a.IsWindowVisible(hwnd) && !a.IsIconic(hwnd)) {
        a.GetWindowThreadProcessId(hwnd, pidOut)
        cloaked[0] = 0
        a.DwmInt(hwnd, DWMWA_CLOAKED, cloaked, 4)
        if (pidOut[0] !== process.pid && !cloaked[0]) {
          const buf = Buffer.alloc(512)
          const len = a.GetClassNameW(hwnd, buf, 256)
          const cls = buf.toString('utf16le', 0, Math.max(0, len) * 2)
          if (!SKIP_CLASSES.has(cls)) {
            const r: ScreenRect = { left: 0, top: 0, right: 0, bottom: 0 }
            if (a.DwmRect(hwnd, DWMWA_EXTENDED_FRAME_BOUNDS, r, 16) !== 0) a.GetWindowRect(hwnd, r)
            if (r.right - r.left > 8 && r.bottom - r.top > 8) out.push({ ...r })
          }
        }
      }
    } catch {
      // A window can disappear while we iterate; skip it.
    }
    hwnd = a.GetWindow(hwnd, GW_HWNDNEXT)
  }
  return out
}

/** Disables Windows DWM open/close zoom & fade animations so the capture overlay appears instantaneously. */
export function disableWindowTransitions(nativeHandle: Buffer) {
  const a = getApi()
  if (!a) return
  const hwnd = nativeHandle.length >= 8 ? Number(nativeHandle.readBigUInt64LE(0)) : nativeHandle.readUInt32LE(0)
  const val = Buffer.alloc(4)
  val.writeInt32LE(1, 0)
  a.DwmSetInt(hwnd, DWMWA_TRANSITIONS_FORCEDISABLED, val, 4)
}

/**
 * Captures a physical-pixel rectangle of the virtual desktop as top-down BGRA bytes using GDI BitBlt.
 * Much faster and sharper (exact 1:1 native pixels) than Chromium's desktopCapturer thumbnails.
 */
export function captureScreenRect(x: number, y: number, width: number, height: number): Buffer | null {
  const a = getApi()
  if (!a || width <= 0 || height <= 0) return null
  const hdcScreen = a.GetDC(0)
  if (!hdcScreen) return null
  const hdcMem = a.CreateCompatibleDC(hdcScreen)
  if (!hdcMem) {
    a.ReleaseDC(0, hdcScreen)
    return null
  }
  const hbm = a.CreateCompatibleBitmap(hdcScreen, width, height)
  if (!hbm) {
    a.DeleteDC(hdcMem)
    a.ReleaseDC(0, hdcScreen)
    return null
  }
  const old = a.SelectObject(hdcMem, hbm)
  try {
    if (!a.BitBlt(hdcMem, 0, 0, width, height, hdcScreen, x, y, SRCCOPY | CAPTUREBLT)) return null
    const buf = Buffer.allocUnsafe(width * height * 4)
    const bmi = {
      biSize: 40,
      biWidth: width,
      biHeight: -height,
      biPlanes: 1,
      biBitCount: 32,
      biCompression: 0,
      biSizeImage: 0,
      biXPelsPerMeter: 0,
      biYPelsPerMeter: 0,
      biClrUsed: 0,
      biClrImportant: 0
    }
    const lines = a.GetDIBits(hdcMem, hbm, 0, height, buf, bmi, 0)
    return lines > 0 ? buf : null
  } finally {
    a.SelectObject(hdcMem, old)
    a.DeleteObject(hbm)
    a.DeleteDC(hdcMem)
    a.ReleaseDC(0, hdcScreen)
  }
}
