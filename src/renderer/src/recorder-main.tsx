import { createRoot } from 'react-dom/client'
import { ThemeRoot } from './app/ThemeRoot'
import { RecorderWindow } from './recorder/RecorderBar'

createRoot(document.getElementById('root')!).render(
  <ThemeRoot transparent>
    <RecorderWindow />
  </ThemeRoot>
)
