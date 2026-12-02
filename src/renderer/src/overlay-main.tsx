import { createRoot } from 'react-dom/client'
import { ThemeRoot } from './app/ThemeRoot'
import { CaptureOverlay } from './overlay/CaptureOverlay'

createRoot(document.getElementById('root')!).render(
  <ThemeRoot transparent>
    <CaptureOverlay />
  </ThemeRoot>
)
