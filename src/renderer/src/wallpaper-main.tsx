import { createRoot } from 'react-dom/client'
import { WallpaperHost } from './wallpaper/WallpaperHost'

document.body.style.cssText = 'margin:0;background:#000;overflow:hidden'
createRoot(document.getElementById('root')!).render(<WallpaperHost />)
