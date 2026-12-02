import { Button, Input, Spin, Tooltip } from 'antd'
import {
  ArrowUpRight01Icon,
  BlurIcon,
  Cancel01Icon,
  CircleIcon,
  Copy01Icon,
  FloppyDiskIcon,
  OneCircleIcon,
  PencilEdit01Icon,
  PinIcon,
  RecordIcon,
  ScanIcon,
  Square01Icon,
  TextFontIcon,
  Tick02Icon,
  TranslateIcon,
  Undo02Icon
} from '@hugeicons/core-free-icons'
import { Icon } from '@/components/Icon'
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent, type ReactElement } from 'react'
import type { CaptureAction, CaptureFrame, CaptureMode } from '@shared/ipc-types'
import { drawShapes, FONT, hitShape, moveShape, norm, textSize, type Box, type Pt, type Shape, type Tool } from './draw'

type Handle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w'
type Drag =
  | { kind: 'new'; origin: Pt; candidate: Box; moved: boolean }
  | { kind: 'move'; origin: Pt; start: Box }
  | { kind: 'resize'; handle: Handle; start: Box; origin: Pt }
  | { kind: 'draw' }
  | { kind: 'moveShape'; idx: number; origin: Pt; start: Shape }

const COLORS = ['#e81123', '#ffb900', '#16c60c', '#0078d4', '#ffffff', '#000000']
const WIDTHS = [2, 4, 8]
const MAG_COLS = 15
const MAG_ROWS = 11
const MAG_ZOOM = 8

const tools: [Tool, string, ReactElement][] = [
  ['rect', '矩形', <Icon key="r" icon={Square01Icon} />],
  ['ellipse', '椭圆', <Icon key="e" icon={CircleIcon} />],
  ['arrow', '箭头', <Icon key="a" icon={ArrowUpRight01Icon} />],
  ['pen', '画笔', <Icon key="p" icon={PencilEdit01Icon} />],
  ['mosaic', '马赛克', <Icon key="m" icon={BlurIcon} />],
  ['text', '文字', <Icon key="t" icon={TextFontIcon} />],
  ['number', '序号', <Icon key="n" icon={OneCircleIcon} />]
]

const inside = (r: Box, [x, y]: Pt) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h
const cursors: Record<Handle, string> = { nw: 'nwse-resize', se: 'nwse-resize', ne: 'nesw-resize', sw: 'nesw-resize', n: 'ns-resize', s: 'ns-resize', e: 'ew-resize', w: 'ew-resize' }

function handlePoints({ x, y, w, h }: Box): [Handle, number, number][] {
  return [
    ['nw', x, y],
    ['n', x + w / 2, y],
    ['ne', x + w, y],
    ['e', x + w, y + h / 2],
    ['se', x + w, y + h],
    ['s', x + w / 2, y + h],
    ['sw', x, y + h],
    ['w', x, y + h / 2]
  ]
}

function resize(start: Box, handle: Handle, dx: number, dy: number): Box {
  let [x1, y1, x2, y2] = [start.x, start.y, start.x + start.w, start.y + start.h]
  if (handle.includes('w')) x1 += dx
  if (handle.includes('e')) x2 += dx
  if (handle.includes('n')) y1 += dy
  if (handle.includes('s')) y2 += dy
  return norm([x1, y1], [x2, y2])
}

function clampBox(b: Box, W: number, H: number): Box {
  const x = Math.max(0, Math.min(b.x, W))
  const y = Math.max(0, Math.min(b.y, H))
  return { x, y, w: Math.min(b.w - (x - b.x), W - x), h: Math.min(b.h - (y - b.y), H - y) }
}

const hex = (r: number, g: number, b: number) => '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase()

/** Converts the BGRA frame from main into RGBA and paints it once. */
function paintFrame(canvas: HTMLCanvasElement, frame: CaptureFrame) {
  canvas.width = frame.width
  canvas.height = frame.height
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  const img = ctx.createImageData(frame.width, frame.height)
  const src32 = new Uint32Array(frame.data.buffer, frame.data.byteOffset, frame.data.byteLength >> 2)
  const dst32 = new Uint32Array(img.data.buffer)
  for (let i = 0; i < dst32.length; i++) {
    const px = src32[i]
    dst32[i] = ((px & 0xff) << 16) | (px & 0x0000ff00) | ((px >>> 16) & 0xff) | 0xff000000
  }
  ctx.putImageData(img, 0, 0)
}

export function CaptureOverlay() {
  const bgRef = useRef<HTMLCanvasElement>(null)
  const annRef = useRef<HTMLCanvasElement>(null)
  const magRef = useRef<HTMLCanvasElement>(null)
  const toolbarRef = useRef<HTMLDivElement>(null)
  const textRef = useRef<HTMLTextAreaElement>(null)

  const [mode, setMode] = useState<CaptureMode>('region')
  const [active, setActive] = useState(false)
  const [frame, setFrame] = useState<{ scale: number; windows: Box[] } | null>(null)
  const [sel, setSel] = useState<Box | null>(null)
  const [drag, setDrag] = useState<Drag | null>(null)
  const [mouse, setMouse] = useState<Pt | null>(null)
  const [color, setColorState] = useState<string | null>(null)
  const [tool, setTool] = useState<Tool | null>(null)
  const [stroke, setStroke] = useState(COLORS[0])
  const [width, setWidth] = useState(WIDTHS[1])
  const [shapes, setShapes] = useState<Shape[]>([])
  const [selectedShape, setSelectedShape] = useState(-1)
  const [editing, setEditing] = useState<{ at: Pt; value: string } | null>(null)
  const [tbSize, setTbSize] = useState({ w: 600, h: 40 })
  const [busy, setBusy] = useState(false)
  const [copiedColor, setCopiedColor] = useState(false)
  const [ocrPanel, setOcrPanel] = useState<{ loading: boolean; title: string; text: string; translated?: string } | null>(null)

  const isRecord = mode === 'record'
  const W = window.innerWidth
  const H = window.innerHeight
  const scale = frame?.scale ?? window.devicePixelRatio

  // ---- load the frozen frame (or receive pre-warmed capture-start), then tell main we can be shown ----
  useEffect(() => {
    const startSession = (f: CaptureFrame, m: CaptureMode, isActive: boolean) => {
      if (!bgRef.current) return
      paintFrame(bgRef.current, f)
      const windows = f.windows.map((r) => ({ x: r.x, y: r.y, w: r.width, h: r.height }))
      setMode(m)
      setActive(isActive)
      setFrame({ scale: f.scale, windows })
      setSel(m === 'full' && isActive ? { x: 0, y: 0, w: window.innerWidth, h: window.innerHeight } : null)
      setDrag(null)
      setMouse(null)
      setTool(null)
      setShapes([])
      setSelectedShape(-1)
      setEditing(null)
      setBusy(false)
      setOcrPanel(null)
      // Wait two animation frames so the canvas pixels are committed to the GPU before showing the window.
      requestAnimationFrame(() => requestAnimationFrame(() => window.suxin.captureReady()))
    }

    const offStart = window.suxin.on('capture-start', ({ mode: m, active: isActive, frame: f }) => {
      startSession(f, m, isActive)
    })
    const offReset = window.suxin.on('capture-reset', () => {
      if (bgRef.current) {
        const ctx = bgRef.current.getContext('2d')
        ctx?.clearRect(0, 0, bgRef.current.width, bgRef.current.height)
      }
      setFrame(null)
      setSel(null)
      setDrag(null)
      setMouse(null)
      setTool(null)
      setShapes([])
      setSelectedShape(-1)
      setEditing(null)
      setBusy(false)
      setOcrPanel(null)
    })

    window.suxin.getCaptureFrame().then((f) => {
      if (!f) return
      const ext = f as CaptureFrame & { mode?: CaptureMode; active?: boolean }
      startSession(f, ext.mode ?? 'region', ext.active ?? false)
    })

    return () => {
      offStart()
      offReset()
    }
  }, [])

  // ---- annotation layer ----
  useEffect(() => {
    const c = annRef.current
    if (!c || !frame) return
    c.width = Math.round(W * scale)
    c.height = Math.round(H * scale)
  }, [frame, W, H, scale])

  useEffect(() => {
    const c = annRef.current
    const bg = bgRef.current
    if (!c || !bg || !frame) return
    const ctx = c.getContext('2d')!
    ctx.setTransform(scale, 0, 0, scale, 0, 0)
    ctx.clearRect(0, 0, W, H)
    if (!sel) return
    ctx.save()
    ctx.beginPath()
    ctx.rect(sel.x, sel.y, sel.w, sel.h)
    ctx.clip()
    drawShapes(ctx, shapes, bg, scale, selectedShape)
    ctx.restore()
  }, [shapes, sel, selectedShape, frame, W, H, scale])

  // ---- magnifier + colour under cursor ----
  useEffect(() => {
    const bg = bgRef.current
    const mag = magRef.current
    if (!bg || !mag || !mouse || !frame) return
    const px = Math.min(bg.width - 1, Math.max(0, Math.floor(mouse[0] * scale)))
    const py = Math.min(bg.height - 1, Math.max(0, Math.floor(mouse[1] * scale)))
    const m = mag.getContext('2d')!
    m.imageSmoothingEnabled = false
    m.fillStyle = '#000'
    m.fillRect(0, 0, mag.width, mag.height)
    m.drawImage(bg, px - (MAG_COLS >> 1), py - (MAG_ROWS >> 1), MAG_COLS, MAG_ROWS, 0, 0, MAG_COLS * MAG_ZOOM, MAG_ROWS * MAG_ZOOM)
    const [r, g, b] = bg.getContext('2d', { willReadFrequently: true })!.getImageData(px, py, 1, 1).data
    setColorState(`${hex(r, g, b)}|${r}, ${g}, ${b}`)
  }, [mouse, frame, scale])

  useLayoutEffect(() => {
    if (toolbarRef.current) setTbSize({ w: toolbarRef.current.offsetWidth, h: toolbarRef.current.offsetHeight })
  }, [sel, tool, editing])

  const close = () => window.suxin.closeCapture()

  const commitText = useCallback(() => {
    setEditing((ed) => {
      if (ed && ed.value.trim()) setShapes((s) => [...s, { tool: 'text', color: stroke, width, pts: [ed.at], text: ed.value }])
      return null
    })
  }, [stroke, width])

  const renderSelectionPng = useCallback(async (): Promise<Uint8Array | null> => {
    const bg = bgRef.current
    if (!bg || !sel || sel.w < 1 || sel.h < 1) return null
    const all = editing?.value.trim() ? [...shapes, { tool: 'text' as const, color: stroke, width, pts: [editing.at], text: editing.value }] : shapes
    // Fractional scaling (e.g. 150%) makes CSS size × scale overshoot the real frame by a pixel or two.
    const sx = Math.min(Math.round(sel.x * scale), bg.width - 1)
    const sy = Math.min(Math.round(sel.y * scale), bg.height - 1)
    const out = document.createElement('canvas')
    out.width = Math.max(1, Math.min(Math.round(sel.w * scale), bg.width - sx))
    out.height = Math.max(1, Math.min(Math.round(sel.h * scale), bg.height - sy))
    const ctx = out.getContext('2d')!
    ctx.drawImage(bg, sx, sy, out.width, out.height, 0, 0, out.width, out.height)
    ctx.setTransform(scale, 0, 0, scale, -sel.x * scale, -sel.y * scale)
    drawShapes(ctx, all, bg, scale)
    const blob = await new Promise<Blob | null>((r) => out.toBlob(r, 'image/png'))
    if (!blob) return null
    return new Uint8Array(await blob.arrayBuffer())
  }, [sel, shapes, editing, stroke, width, scale])

  // ---- export selection (+ annotations) as PNG and hand it to main ----
  const finish = useCallback(
    async (action: CaptureAction) => {
      if (!sel || sel.w < 1 || sel.h < 1 || busy) return
      setBusy(true)
      if (action === 'record') {
        window.suxin.finishCapture({ action, png: new Uint8Array(0), rect: { x: sel.x, y: sel.y, width: sel.w, height: sel.h } })
        return
      }
      const png = await renderSelectionPng()
      if (!png) return setBusy(false)
      window.suxin.finishCapture({ action, png, rect: { x: sel.x, y: sel.y, width: sel.w, height: sel.h } })
    },
    [sel, busy, renderSelectionPng]
  )

  const runOcr = useCallback(
    async (andTranslate: boolean) => {
      const png = await renderSelectionPng()
      if (!png) return
      setOcrPanel({ loading: true, title: andTranslate ? '截图翻译' : '文字识别', text: '' })
      try {
        const text = await window.suxin.ocrImage(png)
        if (!text) return setOcrPanel({ loading: false, title: andTranslate ? '截图翻译' : '文字识别', text: '（未识别到文字）' })
        if (!andTranslate) return setOcrPanel({ loading: false, title: '文字识别', text })
        const translated = await window.suxin.translateText(text)
        setOcrPanel({ loading: false, title: '截图翻译', text, translated: translated || text })
      } catch (err) {
        setOcrPanel({ loading: false, title: '识别失败', text: err instanceof Error ? err.message : String(err) })
      }
    },
    [renderSelectionPng]
  )

  // ---- keyboard ----
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing) return
      if (e.target instanceof HTMLElement && (e.target.tagName === 'TEXTAREA' || e.target.tagName === 'INPUT')) {
        if (e.key === 'Escape' && editing) setEditing(null)
        return
      }
      if (editing) {
        if (e.key === 'Escape') setEditing(null)
        return // textarea handles the rest
      }
      if (e.key === 'Escape') return close()
      if (isRecord) {
        if (e.key === 'Enter') void finish('record')
        else if (sel && e.key.startsWith('Arrow')) {
          e.preventDefault()
          const step = e.shiftKey ? 10 : 1
          const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key]
          if (d) setSel(clampBox({ ...sel, x: sel.x + d[0], y: sel.y + d[1] }, W, H))
        }
        return
      }
      if (e.key === 'Enter' || (e.ctrlKey && e.key.toLowerCase() === 'c')) return void finish('copy')
      if (e.ctrlKey && e.key.toLowerCase() === 's') return void finish('save')
      if (e.ctrlKey && e.key.toLowerCase() === 't') return void finish('pin')
      if (e.ctrlKey && e.key.toLowerCase() === 'z') {
        setSelectedShape(-1)
        return setShapes((s) => s.slice(0, -1))
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedShape >= 0) {
        setShapes((s) => s.filter((_, i) => i !== selectedShape))
        setSelectedShape(-1)
        return
      }
      if (e.key.toLowerCase() === 'c' && !e.ctrlKey && color) {
        window.suxin.copyText(color.split('|')[0])
        setCopiedColor(true)
        setTimeout(() => setCopiedColor(false), 1200)
        return
      }
      if (sel && e.key.startsWith('Arrow')) {
        e.preventDefault()
        const step = e.shiftKey ? 10 : 1
        const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key]
        if (d) setSel(clampBox({ ...sel, x: sel.x + d[0], y: sel.y + d[1] }, W, H))
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [editing, finish, color, sel, selectedShape, isRecord, W, H])

  useEffect(() => {
    if (editing) setTimeout(() => textRef.current?.focus(), 0)
  }, [editing?.at])

  // ---- pointer ----
  const pt = (e: { clientX: number; clientY: number }): Pt => [e.clientX, e.clientY]
  const hoverCandidate = (p: Pt): Box => frame?.windows.find((r) => inside(r, p)) ?? { x: 0, y: 0, w: W, h: H }

  const onDown = (e: PointerEvent<HTMLDivElement>) => {
    if (!frame || busy) return
    if (editing) commitText()
    if (e.button === 2) {
      if (sel) {
        setSel(null)
        setShapes([])
        setTool(null)
      } else close()
      return
    }
    if (e.button !== 0) return
    const p = pt(e)
    e.currentTarget.setPointerCapture(e.pointerId)
    if (sel && tool && inside(sel, p)) {
      setSelectedShape(-1)
      if (tool === 'text') return setEditing({ at: p, value: '' })
      if (tool === 'number') {
        const n = shapes.filter((s) => s.tool === 'number').length + 1
        return setShapes([...shapes, { tool, color: stroke, width, pts: [p], n }])
      }
      setShapes([...shapes, { tool, color: stroke, width, pts: [p, p] }])
      return setDrag({ kind: 'draw' })
    }
    if (sel && inside(sel, p) && !tool) {
      const hit = hitShape(shapes, p)
      if (hit >= 0) {
        setSelectedShape(hit)
        return setDrag({ kind: 'moveShape', idx: hit, origin: p, start: shapes[hit] })
      }
      setSelectedShape(-1)
      return setDrag({ kind: 'move', origin: p, start: sel })
    }
    if (sel && shapes.length) return // don't lose annotations on a stray click outside
    setSelectedShape(-1)
    setOcrPanel(null)
    setTool(null)
    setShapes([])
    setSel(null)
    setDrag({ kind: 'new', origin: p, candidate: hoverCandidate(p), moved: false })
  }

  const onMove = (e: PointerEvent) => {
    const p = pt(e)
    setMouse(p)
    if (!drag) return
    if (drag.kind === 'new') {
      const moved = drag.moved || Math.hypot(p[0] - drag.origin[0], p[1] - drag.origin[1]) > 4
      if (moved) {
        setSel(norm(drag.origin, p))
        if (!drag.moved) setDrag({ ...drag, moved: true })
      }
    } else if (drag.kind === 'move') {
      const nx = Math.min(Math.max(drag.start.x + p[0] - drag.origin[0], 0), W - drag.start.w)
      const ny = Math.min(Math.max(drag.start.y + p[1] - drag.origin[1], 0), H - drag.start.h)
      setSel({ ...drag.start, x: nx, y: ny })
    } else if (drag.kind === 'resize') {
      setSel(clampBox(resize(drag.start, drag.handle, p[0] - drag.origin[0], p[1] - drag.origin[1]), W, H))
    } else if (drag.kind === 'moveShape') {
      const dx = p[0] - drag.origin[0]
      const dy = p[1] - drag.origin[1]
      setShapes((list) => list.map((s, i) => (i === drag.idx ? moveShape(drag.start, dx, dy) : s)))
    } else {
      setShapes((list) => {
        const last = list[list.length - 1]
        const pts = last.tool === 'pen' ? [...last.pts, p] : [last.pts[0], p]
        return [...list.slice(0, -1), { ...last, pts }]
      })
    }
  }

  const onUp = () => {
    if (drag?.kind === 'new') {
      // A click without dragging takes the window (or whole display) under the cursor.
      if (!drag.moved) setSel(clampBox(drag.candidate, W, H))
      else if (sel && (sel.w < 3 || sel.h < 3)) setSel(null)
    }
    setDrag(null)
  }

  const startResize = (handle: Handle) => (e: PointerEvent) => {
    e.stopPropagation()
    if (!sel) return
    ;(e.target as HTMLElement).setPointerCapture(e.pointerId)
    setDrag({ kind: 'resize', handle, start: sel, origin: pt(e) })
  }

  // ---- layout ----
  const preview: Box | null = sel ?? (mouse && !drag && frame ? hoverCandidate(mouse) : null)
  const showToolbar = !!sel && sel.w > 0 && (!drag || drag.kind === 'draw') && !busy
  let tbTop = sel ? sel.y + sel.h + 8 : 0
  if (sel && tbTop + tbSize.h > H - 8) tbTop = sel.y - tbSize.h - 8
  if (sel && tbTop < 8) tbTop = sel.y + sel.h - tbSize.h - 8
  const tbLeft = sel ? Math.min(Math.max(sel.x + sel.w - tbSize.w, 8), W - tbSize.w - 8) : 0
  const showMagnifier = active && mouse && frame && !tool && (!sel || drag?.kind === 'new' || drag?.kind === 'resize')
  const [colorHex, colorRgb] = (color ?? '|').split('|')
  const magW = MAG_COLS * MAG_ZOOM
  const magH = MAG_ROWS * MAG_ZOOM

  return (
    <div
      className="cap-root"
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onDoubleClick={(e) => sel && inside(sel, pt(e)) && !tool && finish(isRecord ? 'record' : 'copy')}
      onContextMenu={(e) => e.preventDefault()}
      style={{ cursor: tool ? 'crosshair' : drag?.kind === 'resize' ? cursors[drag.handle] : undefined }}
    >
      <canvas ref={bgRef} className="cap-layer" />
      <canvas ref={annRef} className="cap-layer" />

      {!preview && <div className="cap-mask" />}
      {preview && (
        <div
          className={`cap-sel${sel ? '' : ' candidate'}`}
          style={{ left: preview.x, top: preview.y, width: preview.w, height: preview.h, cursor: sel ? (tool ? 'crosshair' : 'move') : undefined }}
        />
      )}

      {sel && !tool && !busy &&
        handlePoints(sel).map(([h, x, y]) => (
          <div key={h} className="cap-handle" style={{ left: x - 4, top: y - 4, cursor: cursors[h] }} onPointerDown={startResize(h)} />
        ))}
      {preview && (
        <div className="cap-size" style={{ left: preview.x, top: preview.y > 28 ? preview.y - 26 : preview.y + 4 }}>
          {Math.round(preview.w * scale)} × {Math.round(preview.h * scale)}
        </div>
      )}

      {editing && (
        <textarea
          ref={textRef}
          className="cap-text"
          value={editing.value}
          rows={Math.max(1, editing.value.split('\n').length)}
          onChange={(e) => setEditing({ ...editing, value: e.target.value })}
          onPointerDown={(e) => e.stopPropagation()}
          onKeyDown={(e) => {
            e.stopPropagation()
            if (e.nativeEvent.isComposing) return
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault()
              commitText()
            } else if (e.key === 'Escape') {
              e.preventDefault()
              setEditing(null)
            }
          }}
          style={{ left: editing.at[0], top: editing.at[1], color: stroke, font: `600 ${textSize(width)}px ${FONT}`, lineHeight: 1.3 }}
          placeholder="输入文字，Enter 确认"
        />
      )}

      {showMagnifier && (
        <div className="cap-magnifier" style={{ left: Math.min(mouse[0] + 20, W - magW - 12), top: mouse[1] + 20 + magH + 60 > H ? mouse[1] - magH - 80 : mouse[1] + 20 }}>
          <div className="zoom" style={{ width: magW, height: magH }}>
            <canvas ref={magRef} width={magW} height={magH} />
          </div>
          <div className="info">
            <div>
              ({Math.round(mouse[0] * scale)}, {Math.round(mouse[1] * scale)})
            </div>
            <div className="row" style={{ gap: 6 }}>
              <span className="chip" style={{ background: colorHex }} />
              {colorHex}
            </div>
            <div style={{ opacity: 0.75 }}>RGB {colorRgb}</div>
            <div style={{ opacity: 0.75 }}>{copiedColor ? '已复制色值 ✓' : '按 C 复制色值'}</div>
          </div>
        </div>
      )}

      {!sel && active && frame && !drag && (
        <div className="cap-hint">
          {isRecord ? '拖动框选要录制的区域，或单击选择窗口' : mode === 'window' ? '单击选择窗口' : '拖动框选区域，或单击选择窗口'} · Esc 退出
        </div>
      )}

      {showToolbar && isRecord && (
        <div ref={toolbarRef} className="cap-toolbar" style={{ left: tbLeft, top: tbTop }} onPointerDown={(e) => e.stopPropagation()}>
          <span className="muted" style={{ padding: '0 8px', fontSize: 'var(--ant-font-size-sm)' }}>
            {Math.round(sel!.w * scale)} × {Math.round(sel!.h * scale)} · Enter 开始
          </span>
          <Button type="text" icon={<Icon icon={Cancel01Icon} />} onClick={close}>
            取消
          </Button>
          <Button type="primary" danger icon={<Icon icon={RecordIcon} />} onClick={() => finish('record')}>
            开始录制
          </Button>
        </div>
      )}

      {showToolbar && !isRecord && (
        <div ref={toolbarRef} className="cap-toolbar" style={{ left: tbLeft, top: tbTop }} onPointerDown={(e) => e.stopPropagation()}>
          {tools.map(([key, label, icon]) => (
            <Tooltip key={key} title={label}>
              <Button type={tool === key ? 'primary' : 'text'} icon={icon} onClick={() => setTool(tool === key ? null : key)} />
            </Tooltip>
          ))}
          <div className="sep" />
          {COLORS.map((c) => (
            <button key={c} className={`swatch${stroke === c ? ' active' : ''}`} style={{ background: c }} onClick={() => setStroke(c)} aria-label={c} />
          ))}
          <div className="sep" />
          {WIDTHS.map((w) => (
            <Button key={w} type={width === w ? 'default' : 'text'} size="small" onClick={() => setWidth(w)} style={{ minWidth: 28 }} aria-label={`粗细 ${w}`}>
              <span style={{ width: w + 2, height: w + 2, borderRadius: '50%', background: 'currentColor', display: 'block' }} />
            </Button>
          ))}
          <div className="sep" />
          <Tooltip title="撤销 Ctrl+Z">
            <Button type="text" icon={<Icon icon={Undo02Icon} />} disabled={!shapes.length} onClick={() => setShapes(shapes.slice(0, -1))} />
          </Tooltip>
          <Tooltip title="文字识别 (OCR)">
            <Button type="text" icon={<Icon icon={ScanIcon} />} onClick={() => void runOcr(false)} />
          </Tooltip>
          <Tooltip title="一键翻译">
            <Button type="text" icon={<Icon icon={TranslateIcon} />} onClick={() => void runOcr(true)} />
          </Tooltip>
          <div className="sep" />
          <Tooltip title="钉到桌面 Ctrl+T">
            <Button type="text" icon={<Icon icon={PinIcon} />} onClick={() => finish('pin')} />
          </Tooltip>
          <Tooltip title="另存为 Ctrl+S">
            <Button type="text" icon={<Icon icon={FloppyDiskIcon} />} onClick={() => finish('save')} />
          </Tooltip>
          <Tooltip title="取消 Esc">
            <Button type="text" icon={<Icon icon={Cancel01Icon} />} onClick={close} />
          </Tooltip>
          <Tooltip title="复制 Enter / 双击">
            <Button type="primary" icon={<Icon icon={Tick02Icon} />} onClick={() => finish('copy')} />
          </Tooltip>
        </div>
      )}

      {ocrPanel && sel && (
        <div
          className="cap-toolbar"
          onPointerDown={(e) => e.stopPropagation()}
          style={{
            left: Math.min(Math.max(sel.x, 8), W - 380),
            top: tbTop + tbSize.h + 190 < H ? tbTop + tbSize.h + 8 : Math.max(8, tbTop - 190),
            width: 360,
            flexDirection: 'column',
            alignItems: 'stretch',
            padding: 10,
            gap: 8
          }}
        >
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <span style={{ fontWeight: 600 }}>{ocrPanel.title}</span>
            <div className="row" style={{ gap: 4 }}>
              {!ocrPanel.loading && (
                <Tooltip title="复制结果">
                  <Button
                    size="small"
                    type="text"
                    icon={<Icon icon={Copy01Icon} />}
                    onClick={() => window.suxin.copyText(ocrPanel.translated ?? ocrPanel.text)}
                  />
                </Tooltip>
              )}
              <Button size="small" type="text" icon={<Icon icon={Cancel01Icon} />} onClick={() => setOcrPanel(null)} />
            </div>
          </div>
          {ocrPanel.loading ? (
            <div style={{ padding: 16, textAlign: 'center' }}><Spin size="small" /></div>
          ) : (
            <Input.TextArea
              readOnly
              autoSize={{ minRows: 2, maxRows: 7 }}
              value={ocrPanel.translated ? `${ocrPanel.translated}\n\n--- 原文 ---\n${ocrPanel.text}` : ocrPanel.text}
            />
          )}
        </div>
      )}
    </div>
  )
}
