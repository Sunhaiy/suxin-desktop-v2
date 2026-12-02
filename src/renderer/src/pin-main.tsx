import { createRoot } from 'react-dom/client'
import { ThemeRoot } from './app/ThemeRoot'
import { PinWindow } from './pin/PinWindow'

createRoot(document.getElementById('root')!).render(
  <ThemeRoot>
    <PinWindow />
  </ThemeRoot>
)
