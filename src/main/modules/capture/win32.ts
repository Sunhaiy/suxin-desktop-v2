import koffi from 'koffi'

export interface ScreenRect {
  left: number
  top: number
  right: number
  bottom: number
}

const GW_HWNDNEXT = 2
const DWMWA_EXTENDED_FRAME_BOUNDS = 9
const DWMWA_CLOAKED = 14
const SKIP_CLASSES = new Set(['Progman', 'WorkerW', 'Windows.UI.Core.CoreWindow'])

type Api = ReturnType<typeof load>
let api: Api | null | undefined

function load() {
  const user32 = koffi.load('user32.dll')
  const dwmapi = koffi.load('dwmapi.dll')
  const RECT = koffi.struct('SUXIN_RECT', { left: 'long', top: 'long', right: 'long', bottom: 'long' })
  const HWND = koffi.pointer('SUXIN_HWND', koffi.opaque())
  return {
    GetTopWindow: user32.func('GetTopWindow', HWND, [HWND]),
    GetWindow: user32.func('GetWindow', HWND, [HWND, 'uint32']),
    IsWindowVisible: user32.func('IsWindowVisible', 'bool', [HWND]),
    IsIconic: user32.func('IsIconic', 'bool', [HWND]),
    GetWindowRect: user32.func('GetWindowRect', 'bool', [HWND, koffi.out(koffi.pointer(RECT))]),
    GetWindowThreadProcessId: user32.func('GetWindowThreadProcessId', 'uint32', [HWND, koffi.out(koffi.pointer('uint32'))]),
    GetClassNameW: user32.func('GetClassNameW', 'int', [HWND, 'void *', 'int']),
    DwmRect: dwmapi.func('DwmGetWindowAttribute', 'long', [HWND, 'uint32', koffi.out(koffi.pointer(RECT)), 'uint32']),
    DwmInt: dwmapi.func('DwmGetWindowAttribute', 'long', [HWND, 'uint32', koffi.out(koffi.pointer('int')), 'uint32'])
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
