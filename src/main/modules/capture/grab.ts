import { desktopCapturer, screen, type Display } from 'electron'
import type { Rect } from '@shared/ipc-types'
import { captureScreenRect, listWindowRects, type ScreenRect } from './win32'

export interface DisplayFrame {
  display: Display
  width: number
  height: number
  /** Raw top-down BGRA pixels at physical resolution. */
  bitmap: Buffer
  /** Window rects clipped to this display, relative to it, in DIP (= overlay CSS px). */
  windows: Rect[]
}

const physicalSize = (d: Display) => ({
  width: Math.round(d.bounds.width * d.scaleFactor),
  height: Math.round(d.bounds.height * d.scaleFactor)
})

function clipWindows(display: Display, windowRects: ScreenRect[]): Rect[] {
  const b = display.bounds
  const windows: Rect[] = []
  for (const r of windowRects) {
    const dip = screen.screenToDipRect(null, { x: r.left, y: r.top, width: r.right - r.left, height: r.bottom - r.top })
    const x1 = Math.max(dip.x, b.x)
    const y1 = Math.max(dip.y, b.y)
    const x2 = Math.min(dip.x + dip.width, b.x + b.width)
    const y2 = Math.min(dip.y + dip.height, b.y + b.height)
    if (x2 - x1 > 4 && y2 - y1 > 4) windows.push({ x: x1 - b.x, y: y1 - b.y, width: x2 - x1, height: y2 - y1 })
  }
  return windows
}

/** Freezes every display at exact 1:1 physical resolution, plus the window layout at that moment. */
export async function grabDisplays(): Promise<Map<number, DisplayFrame>> {
  const windowRects = listWindowRects()
  const displays = screen.getAllDisplays()
  const result = new Map<number, DisplayFrame>()

  if (process.platform === 'win32') {
    for (const display of displays) {
      const phys = screen.dipToScreenRect(null, display.bounds)
      const bitmap = captureScreenRect(phys.x, phys.y, phys.width, phys.height)
      if (bitmap) {
        result.set(display.id, { display, width: phys.width, height: phys.height, bitmap, windows: clipWindows(display, windowRects) })
      }
    }
    if (result.size === displays.length) return result
  }

  // Fallback for non-Windows or any display where GDI capture failed.
  const missing = displays.filter((d) => !result.has(d.id))
  const maxW = Math.max(...missing.map((d) => physicalSize(d).width))
  const maxH = Math.max(...missing.map((d) => physicalSize(d).height))
  const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: maxW, height: maxH } })

  missing.forEach((display, i) => {
    const source = sources.find((s) => s.display_id === String(display.id)) ?? sources[i]
    if (!source) return
    const want = physicalSize(display)
    let image = source.thumbnail
    const got = image.getSize()
    if (Math.abs(got.width - want.width) > 2 || Math.abs(got.height - want.height) > 2) image = image.resize({ ...want, quality: 'best' })
    const size = image.getSize()
    result.set(display.id, { display, width: size.width, height: size.height, bitmap: image.toBitmap(), windows: clipWindows(display, windowRects) })
  })
  return result
}
