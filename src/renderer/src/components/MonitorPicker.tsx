import type { CSSProperties, ReactNode } from 'react'
import { useSystem } from '@/stores/system'

/** Draws the real display arrangement (from Electron's screen API) scaled into a small box. */
export function MonitorPicker({
  selected,
  onSelect,
  height = 96,
  thumbStyle,
  content
}: {
  selected: number | null
  onSelect(id: number): void
  height?: number
  thumbStyle?: (id: number) => CSSProperties
  /** Rendered inside each display box (e.g. the wallpaper on it). */
  content?: (id: number) => ReactNode
}) {
  const displays = useSystem((s) => s.system?.displays ?? [])
  if (!displays.length) return null
  const minX = Math.min(...displays.map((d) => d.bounds.x))
  const minY = Math.min(...displays.map((d) => d.bounds.y))
  const maxX = Math.max(...displays.map((d) => d.bounds.x + d.bounds.width))
  const maxY = Math.max(...displays.map((d) => d.bounds.y + d.bounds.height))
  const scale = height / (maxY - minY)
  const gap = 6
  // Horizontal rank decides how many gaps to insert before a display, so neighbours never overlap.
  const rank = new Map([...displays].sort((a, b) => a.bounds.x - b.bounds.x).map((d, i) => [d.id, i]))

  return (
    <div className="monitors" style={{ height, width: (maxX - minX) * scale + gap * (displays.length - 1) }}>
      {displays.map((d, i) => (
        <div
          key={d.id}
          className={`monitor${selected === d.id ? ' selected' : ''}`}
          title={`${d.label} · ${Math.round(d.bounds.width * d.scaleFactor)}×${Math.round(d.bounds.height * d.scaleFactor)}`}
          onClick={() => onSelect(d.id)}
          style={{
            left: (d.bounds.x - minX) * scale + rank.get(d.id)! * gap,
            top: (d.bounds.y - minY) * scale,
            width: d.bounds.width * scale,
            height: d.bounds.height * scale,
            ...thumbStyle?.(d.id)
          }}
        >
          {content?.(d.id)}
          <span style={{ position: 'relative' }}>{i + 1}</span>
        </div>
      ))}
    </div>
  )
}
