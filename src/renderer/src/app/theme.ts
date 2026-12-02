import { theme, type ThemeConfig } from 'antd'
import type { Appearance } from '@shared/ipc-types'

/** Primary colour presets; the first one is the app default. */
export const PRESETS: { name: string; color: string }[] = [
  { name: '荧光绿', color: '#00f268' },
  { name: '拂晓蓝', color: '#1677ff' },
  { name: '酱紫', color: '#722ed1' },
  { name: '法式洋红', color: '#eb2f96' },
  { name: '薄暮', color: '#f5222d' },
  { name: '日暮', color: '#fa8c16' },
  { name: '明青', color: '#13c2c2' }
]

export const DEFAULT_APPEARANCE: Appearance = { colorPrimary: '#00f268', borderRadius: 8, fontSize: 14, fontWeight: 400, iconStroke: 1.5, compact: false }

/**
 * Surfaces. Dark values are the design spec; light mode mirrors them.
 * chrome = top bar + sidebar, content = main area, card = panels on the content area.
 */
export const SURFACES = {
  dark: { chrome: '#171718', content: '#1d1d1f', card: '#242426', elevated: '#2a2a2d' },
  light: { chrome: '#f3f3f4', content: '#ffffff', card: '#ffffff', elevated: '#ffffff' }
}

/** Bundled variable font first: system CJK fonts only have regular/bold, so weights in between need it. */
const FONT = `"Noto Sans SC Variable", -apple-system, "Segoe UI", "Microsoft YaHei UI", "PingFang SC", sans-serif`

/** Black text on bright primaries (e.g. #00F268), white on dark ones. */
export function onPrimary(hex: string) {
  const n = parseInt(hex.slice(1), 16)
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.4 ? '#000000' : '#ffffff'
}

export function buildTheme(a: Appearance, dark: boolean): ThemeConfig {
  const s = dark ? SURFACES.dark : SURFACES.light
  const fg = onPrimary(a.colorPrimary)
  return {
    algorithm: [dark ? theme.darkAlgorithm : theme.defaultAlgorithm, ...(a.compact ? [theme.compactAlgorithm] : [])],
    cssVar: { key: 'suxin' },
    hashed: false,
    token: {
      colorPrimary: a.colorPrimary,
      colorTextLightSolid: fg,
      borderRadius: a.borderRadius,
      fontSize: a.fontSize,
      fontFamily: FONT,
      fontWeightStrong: Math.min(800, a.fontWeight + 200),
      colorBgLayout: s.content,
      colorBgContainer: s.card,
      colorBgElevated: s.elevated
    },
    components: {
      Button: { fontWeight: a.fontWeight, primaryColor: fg },
      Menu: {
        itemBg: 'transparent',
        subMenuItemBg: 'transparent',
        activeBarBorderWidth: 0,
        itemMarginInline: 0,
        itemColor: dark ? '#ffffff' : 'rgba(0, 0, 0, 0.88)',
        itemHoverColor: dark ? '#ffffff' : 'rgba(0, 0, 0, 0.88)',
        itemHoverBg: dark ? 'rgba(255, 255, 255, 0.06)' : 'rgba(0, 0, 0, 0.04)',
        itemActiveBg: dark ? 'rgba(255, 255, 255, 0.1)' : 'rgba(0, 0, 0, 0.06)',
        itemSelectedBg: a.colorPrimary,
        itemSelectedColor: fg,
        groupTitleColor: dark ? 'rgba(255, 255, 255, 0.45)' : 'rgba(0, 0, 0, 0.45)'
      },
      Segmented: { itemSelectedColor: dark ? '#ffffff' : 'rgba(0, 0, 0, 0.88)' },
      Tooltip: {
        colorBgSpotlight: dark ? s.elevated : 'rgba(0, 0, 0, 0.85)',
        colorTextLightSolid: '#ffffff'
      },
      Slider: {
        trackBg: a.colorPrimary,
        trackHoverBg: a.colorPrimary,
        handleColor: a.colorPrimary,
        handleActiveColor: a.colorPrimary,
        dotActiveBorderColor: a.colorPrimary
      }
    }
  }
}
