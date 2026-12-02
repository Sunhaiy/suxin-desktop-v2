import { App as AntApp, ConfigProvider } from 'antd'
import zhCN from 'antd/locale/zh_CN'
import { useEffect, useMemo, type ReactNode } from 'react'
import { IconStroke } from '@/components/Icon'
import { useSystem } from '@/stores/system'
import { buildTheme, DEFAULT_APPEARANCE, SURFACES } from './theme'
import '@fontsource-variable/noto-sans-sc'
import '@/styles/base.css'
import '@/styles/overlay.css'
import '@/styles/pages.css'

/**
 * Shared root for every window: Ant Design theme from the user's appearance settings.
 * Light/dark comes from main (nativeTheme), so Mica/Acrylic and the UI always agree.
 */
export function ThemeRoot({ children, transparent }: { children: ReactNode; transparent?: boolean }) {
  const { system, settings, ready, init } = useSystem()
  useEffect(() => {
    init()
  }, [init])

  const dark = system?.shouldUseDarkColors ?? false
  const appearance = settings?.appearance ?? DEFAULT_APPEARANCE
  const theme = useMemo(() => buildTheme(appearance, dark), [appearance, dark])

  useEffect(() => {
    const root = document.documentElement
    root.dataset.theme = dark ? 'dark' : 'light'
    const surf = dark ? SURFACES.dark : SURFACES.light
    root.style.setProperty('--sx-font-weight', String(appearance.fontWeight))
    root.style.setProperty('--sx-chrome', surf.chrome)
    root.style.setProperty('--sx-surface', surf.content)
    if (transparent) root.dataset.transparent = 'true'
  }, [dark, transparent, appearance.fontWeight])

  if (!ready) return null
  return (
    <ConfigProvider theme={theme} locale={zhCN} wave={{ disabled: true }}>
      <IconStroke.Provider value={appearance.iconStroke}>
        <AntApp className="app-root">{children}</AntApp>
      </IconStroke.Provider>
    </ConfigProvider>
  )
}
