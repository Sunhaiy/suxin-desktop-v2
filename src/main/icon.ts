import { nativeImage, type NativeImage } from 'electron'

/**
 * Draws the app mark (rounded square in accent color with a white ring) as a BGRA bitmap,
 * so the prototype needs no binary icon assets. Replace with a designed .ico later.
 */
export function createAppIcon(size: number, hex = '#0067C0'): NativeImage {
  const r = parseInt(hex.slice(1, 3), 16)
  const g = parseInt(hex.slice(3, 5), 16)
  const b = parseInt(hex.slice(5, 7), 16)
  const buf = Buffer.alloc(size * size * 4)
  const radius = size * 0.22
  const c = (size - 1) / 2
  const ringOuter = size * 0.3
  const ringInner = size * 0.17

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4
      // rounded-rect coverage
      const dx = Math.max(radius - x - 0.5, 0, x + 0.5 - (size - radius))
      const dy = Math.max(radius - y - 0.5, 0, y + 0.5 - (size - radius))
      const corner = Math.hypot(dx, dy)
      const alpha = Math.max(0, Math.min(1, radius - corner + 0.5))
      if (alpha <= 0) continue
      const d = Math.hypot(x - c, y - c)
      const ring = Math.max(0, Math.min(1, ringOuter - d + 0.5)) * Math.max(0, Math.min(1, d - ringInner + 0.5))
      const pr = r + (255 - r) * ring
      const pg = g + (255 - g) * ring
      const pb = b + (255 - b) * ring
      buf[i] = Math.round(pb * alpha)
      buf[i + 1] = Math.round(pg * alpha)
      buf[i + 2] = Math.round(pr * alpha)
      buf[i + 3] = Math.round(255 * alpha)
    }
  }
  return nativeImage.createFromBitmap(buf, { width: size, height: size })
}
