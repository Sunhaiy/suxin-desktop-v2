import { desktopCapturer, screen, type Display, type NativeImage } from 'electron'
import type { Rect } from '@shared/ipc-types'
import { listWindowRects } from './win32'

export interface DisplayFrame {
  display: Display
  image: NativeImage
  /** Window rects clipped to this display, relative to it, in DIP (= overlay CSS px). */
  windows: Rect[]
}

const physicalSize = (d: Display) => ({
  width: Math.round(d.bounds.width * d.scaleFactor),
  height: Math.round(d.bounds.height * d.scaleFactor)
})

/** Freezes every display at physical resolution, plus the window layout at that moment. */
export async function grabDisplays(): Promise<Map<number, DisplayFrame>> {
  const windowRects = listWindowRects()
  const displays = screen.getAllDisplays()
  const maxW = Math.max(...displays.map((d) => physicalSize(d).width))
  const maxH = Math.max(...displays.map((d) => physicalSize(d).height))
  const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: maxW, height: maxH } })

  const result = new Map<number, DisplayFrame>()
  displays.forEach((display, i) => {
    const source = sources.find((s) => s.display_id === String(display.id)) ?? sources[i]
    if (!source) return
    const want = physicalSize(display)
    let image = source.thumbnail
    const got = image.getSize()
    // Thumbnails are fitted into maxW×maxH, so smaller displays may come back scaled.
    // A 1–2 px gap is only rounding at fractional scaling (1707 DIP × 1.5): keep those pixels untouched.
    if (Math.abs(got.width - want.width) > 2 || Math.abs(got.height - want.height) > 2) image = image.resize({ ...want, quality: 'best' })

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
    result.set(display.id, { display, image, windows })
  })
  return result
}
