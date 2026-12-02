import { useEffect, useRef, useState, type PointerEvent, type WheelEvent } from 'react'

/**
 * Pinned image: drag to move, wheel to zoom (around the cursor), Ctrl+wheel for opacity,
 * double-click or Esc to close, right-click for the menu.
 */
export function PinWindow() {
  const [src, setSrc] = useState<string | null>(null)
  const drag = useRef<{ dx: number; dy: number } | null>(null)

  useEffect(() => {
    let url: string | null = null
    window.suxin.getPinImage().then((img) => {
      if (!img) return
      url = URL.createObjectURL(new Blob([new Uint8Array(img.png)], { type: 'image/png' }))
      setSrc(url)
    })
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && window.suxin.pinClose()
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      if (url) URL.revokeObjectURL(url)
    }
  }, [])

  const onDown = (e: PointerEvent) => {
    if (e.button !== 0) return
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = { dx: e.screenX - window.screenX, dy: e.screenY - window.screenY }
  }
  const onMove = (e: PointerEvent) => {
    if (drag.current) window.suxin.pinMove(e.screenX - drag.current.dx, e.screenY - drag.current.dy)
  }
  const onWheel = (e: WheelEvent) => {
    if (e.ctrlKey) window.suxin.pinOpacity(e.deltaY > 0 ? -0.1 : 0.1)
    else window.suxin.pinZoom(e.deltaY > 0 ? 1 / 1.1 : 1.1, e.clientX, e.clientY)
  }

  return (
    <div
      className="pin-root"
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={() => (drag.current = null)}
      onDoubleClick={() => window.suxin.pinClose()}
      onContextMenu={(e) => {
        e.preventDefault()
        window.suxin.pinMenu()
      }}
      onWheel={onWheel}
    >
      {src && <img src={src} draggable={false} alt="" />}
    </div>
  )
}
