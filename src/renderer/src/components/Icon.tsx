import { HugeiconsIcon, type IconSvgElement } from '@hugeicons/react'
import { createContext, useContext, type CSSProperties, type MouseEvent } from 'react'

/** Stroke width for every icon, set from Settings → 外观. */
export const IconStroke = createContext(1.5)

/** Hugeicons glyph that follows the global stroke width and the surrounding text colour/size. */
export function Icon({ icon, size = '1.15em', color, className, style, onClick }: { icon: IconSvgElement; size?: number | string; color?: string; className?: string; style?: CSSProperties; onClick?(e: MouseEvent<SVGSVGElement>): void }) {
  const stroke = useContext(IconStroke)
  return (
    <HugeiconsIcon
      icon={icon}
      size={size}
      strokeWidth={stroke}
      color={color ?? 'currentColor'}
      className={`sx-icon ${className ?? ''}`}
      style={style}
      onClick={onClick}
      aria-hidden
    />
  )
}
