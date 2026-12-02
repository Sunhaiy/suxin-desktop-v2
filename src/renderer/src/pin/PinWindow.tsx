import { useEffect, useRef, useState, type PointerEvent, type WheelEvent } from 'react'

/**
 * Pinned image: drag to move, wheel to zoom (around the cursor), Ctrl+wheel for opacity,
 * double-click or Esc to close, right-click for the menu.
 */
export function PinWindow() {
  const [src, setSrc] = useState<string | null>(null)
  const [textBox, setTextBox] = useState<{ title: string; text: string } | null>(null)
  const [copied, setCopied] = useState(false)
  const drag = useRef<{ dx: number; dy: number } | null>(null)

  useEffect(() => {
    let url: string | null = null
    window.suxin.getPinImage().then((img) => {
      if (!img) return
      url = URL.createObjectURL(new Blob([new Uint8Array(img.png)], { type: 'image/png' }))
      setSrc(url)
    })
    const offText = window.suxin.on('pin-text', (payload) => {
      setCopied(false)
      setTextBox(payload)
    })
    return () => {
      offText()
      if (url) URL.revokeObjectURL(url)
    }
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (textBox) setTextBox(null)
        else window.suxin.pinClose()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [textBox])

  const onDown = (e: PointerEvent) => {
    if (e.button === 1) {
      e.preventDefault()
      return window.suxin.pinClose()
    }
    if (e.button !== 0) return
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
      <button
        type="button"
        className="pin-close"
        title="关闭 (Esc / 双击)"
        onPointerDown={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation()
          window.suxin.pinClose()
        }}
      >
        ×
      </button>
      {textBox && (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
          style={{
            position: 'fixed',
            inset: 8,
            background: 'rgba(20, 20, 22, 0.92)',
            color: '#fff',
            borderRadius: 8,
            padding: 10,
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
            backdropFilter: 'blur(10px)',
            border: '1px solid rgba(255,255,255,0.14)',
            fontSize: 13
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontWeight: 600 }}>
            <span>{textBox.title}</span>
            <div style={{ display: 'flex', gap: 6 }}>
              <button
                type="button"
                onClick={() => {
                  window.suxin.copyText(textBox.text)
                  setCopied(true)
                  setTimeout(() => setCopied(false), 1200)
                }}
                style={{ cursor: 'pointer', border: 'none', borderRadius: 4, padding: '2px 8px', background: '#00f268', color: '#000', fontWeight: 600 }}
              >
                {copied ? '已复制' : '复制'}
              </button>
              <button
                type="button"
                onClick={() => setTextBox(null)}
                style={{ cursor: 'pointer', border: 'none', borderRadius: 4, padding: '2px 8px', background: 'rgba(255,255,255,0.14)', color: '#fff' }}
              >
                关闭
              </button>
            </div>
          </div>
          <textarea
            readOnly
            value={textBox.text}
            style={{
              flex: 1,
              resize: 'none',
              background: 'transparent',
              border: 'none',
              outline: 'none',
              color: '#f0f0f0',
              fontFamily: 'inherit',
              fontSize: 13,
              lineHeight: 1.5,
              userSelect: 'text'
            }}
          />
        </div>
      )}
    </div>
  )
}
