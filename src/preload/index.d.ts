import type { SuxinApi } from '../shared/ipc-types'

declare global {
  interface Window {
    suxin: SuxinApi
  }
}

export {}
