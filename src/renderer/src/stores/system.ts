import { create } from 'zustand'
import type { Settings, SystemInfo } from '@shared/ipc-types'

interface SystemState {
  system: SystemInfo | null
  settings: Settings | null
  ready: boolean
  init(): Promise<void>
  updateSettings(patch: Partial<Settings>): Promise<string[]>
}

let initialized = false

/** Mirrors main-process settings + system info (accent, dark mode, displays) into the renderer. */
export const useSystem = create<SystemState>((set) => ({
  system: null,
  settings: null,
  ready: false,
  async init() {
    if (initialized) return
    initialized = true
    const [system, settings] = await Promise.all([window.suxin.getSystemInfo(), window.suxin.getSettings()])
    set({ system, settings, ready: true })
    window.suxin.on('system-changed', (system) => set({ system }))
    window.suxin.on('settings-changed', (settings) => set({ settings }))
  },
  async updateSettings(patch) {
    const { settings, hotkeyFailures } = await window.suxin.setSettings(patch)
    set({ settings })
    return hotkeyFailures
  }
}))

export function useIsDark() {
  return useSystem((s) => s.system?.shouldUseDarkColors ?? false)
}
