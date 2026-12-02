export type Tool = 'rect' | 'ellipse' | 'arrow' | 'pen' | 'mosaic' | 'text' | 'number'
export type Pt = [number, number]

export interface Box {
  x: number
  y: number
  w: number
  h: number
}

export interface Shape {
  tool: Tool
  color: string
  width: number
  pts: Pt[]
  n?: number
  text?: string
}

export const FONT = '"Noto Sans SC Variable", "Microsoft YaHei UI", "Segoe UI", sans-serif'
export const textSize = (width: number) => 14 + width * 3
export const numberRadius = (width: number) => 10 + width * 1.5

export const norm = (a: Pt, b: Pt): Box => ({
  x: Math.min(a[0], b[0]),
  y: Math.min(a[1], b[1]),
  w: Math.abs(a[0] - b[0]),
  h: Math.abs(a[1] - b[1])
})

export function shapeBox(s: Shape): Box {
  const a = s.pts[0]
  if (s.tool === 'number') {
    const r = numberRadius(s.width)
    return { x: a[0] - r, y: a[1] - r, w: r * 2, h: r * 2 }
  }
  if (s.tool === 'text') {
    const size = textSize(s.width)
    const lines = (s.text ?? '').split('\n')
    const maxLen = Math.max(1, ...lines.map((l) => l.length))
    return { x: a[0], y: a[1], w: maxLen * size * 0.9, h: lines.length * size * 1.3 }
  }
  let x1 = Infinity
  let y1 = Infinity
  let x2 = -Infinity
  let y2 = -Infinity
  for (const [x, y] of s.pts) {
    if (x < x1) x1 = x
    if (y < y1) y1 = y
    if (x > x2) x2 = x
    if (y > y2) y2 = y
  }
  const pad = Math.max(6, s.width)
  return { x: x1 - pad, y: y1 - pad, w: x2 - x1 + pad * 2, h: y2 - y1 + pad * 2 }
}

export function hitShape(shapes: Shape[], [px, py]: Pt): number {
  for (let i = shapes.length - 1; i >= 0; i--) {
    const b = shapeBox(shapes[i])
    if (px >= b.x && px <= b.x + b.w && py >= b.y && py <= b.y + b.h) return i
  }
  return -1
}

export function moveShape(s: Shape, dx: number, dy: number): Shape {
  return { ...s, pts: s.pts.map(([x, y]) => [x + dx, y + dy]) }
}

/**
 * Draws annotations in CSS-px coordinates onto a context whose transform already maps
 * CSS px to its pixels. `bg` is the frozen frame (physical px) used for mosaic, `scale`
 * converts CSS px to frame px.
 */
export function drawShapes(ctx: CanvasRenderingContext2D, shapes: Shape[], bg: HTMLCanvasElement, scale: number, selectedIdx = -1) {
  shapes.forEach((s, idx) => {
    const a = s.pts[0]
    const b = s.pts[s.pts.length - 1]
    ctx.save()
    ctx.strokeStyle = s.color
    ctx.fillStyle = s.color
    ctx.lineWidth = s.width
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'

    if (s.tool === 'rect') {
      const r = norm(a, b)
      ctx.strokeRect(r.x, r.y, r.w, r.h)
    } else if (s.tool === 'ellipse') {
      const r = norm(a, b)
      ctx.beginPath()
      ctx.ellipse(r.x + r.w / 2, r.y + r.h / 2, r.w / 2, r.h / 2, 0, 0, Math.PI * 2)
      ctx.stroke()
    } else if (s.tool === 'arrow') {
      const ang = Math.atan2(b[1] - a[1], b[0] - a[0])
      const head = 10 + s.width * 3
      const back: Pt = [b[0] - head * 0.8 * Math.cos(ang), b[1] - head * 0.8 * Math.sin(ang)]
      ctx.beginPath()
      ctx.moveTo(a[0], a[1])
      ctx.lineTo(back[0], back[1])
      ctx.stroke()
      ctx.beginPath()
      ctx.moveTo(b[0], b[1])
      ctx.lineTo(b[0] - head * Math.cos(ang - 0.45), b[1] - head * Math.sin(ang - 0.45))
      ctx.lineTo(b[0] - head * Math.cos(ang + 0.45), b[1] - head * Math.sin(ang + 0.45))
      ctx.closePath()
      ctx.fill()
    } else if (s.tool === 'pen') {
      ctx.beginPath()
      s.pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)))
      ctx.stroke()
    } else if (s.tool === 'mosaic') {
      const r = norm(a, b)
      if (r.w >= 1 && r.h >= 1) {
        // Downscale the frozen pixels, then upscale without smoothing → real pixelation.
        const block = 6 + s.width * 2
        const tw = Math.max(1, Math.ceil(r.w / block))
        const th = Math.max(1, Math.ceil(r.h / block))
        const tmp = document.createElement('canvas')
        tmp.width = tw
        tmp.height = th
        tmp.getContext('2d')!.drawImage(bg, r.x * scale, r.y * scale, r.w * scale, r.h * scale, 0, 0, tw, th)
        ctx.imageSmoothingEnabled = false
        ctx.drawImage(tmp, r.x, r.y, r.w, r.h)
      }
    } else if (s.tool === 'number') {
      const rad = numberRadius(s.width)
      ctx.beginPath()
      ctx.arc(a[0], a[1], rad, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = s.color.toLowerCase() === '#ffffff' ? '#000' : '#fff'
      ctx.font = `700 ${rad * 1.1}px ${FONT}`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(String(s.n), a[0], a[1] + 1)
    } else if (s.tool === 'text' && s.text) {
      const size = textSize(s.width)
      ctx.font = `600 ${size}px ${FONT}`
      ctx.textBaseline = 'top'
      // +0.15em matches the half-leading of the 1.3 line-height textarea used while typing
      s.text.split('\n').forEach((line, i) => ctx.fillText(line, a[0], a[1] + size * 0.15 + i * size * 1.3))
    }
    ctx.restore()
    if (idx === selectedIdx) {
      const b = shapeBox(s)
      ctx.save()
      ctx.strokeStyle = '#00f268'
      ctx.lineWidth = 1.5
      ctx.setLineDash([4, 4])
      ctx.strokeRect(b.x, b.y, b.w, b.h)
      ctx.restore()
    }
  })
}
