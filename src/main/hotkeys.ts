import { globalShortcut } from 'electron'
import type { HotkeyAction, HotkeyFailures, Settings } from '@shared/ipc-types'
import { openCaptureOverlay } from './windows/captureOverlay'
import { isRecording, startRecording, stopRecording } from './modules/record/recorder'
import { showMainWindow } from './windows/mainWindow'
import { broadcast } from './windows/common'

const actions: Record<HotkeyAction, () => void> = {
  captureRegion: () => openCaptureOverlay('region'),
  captureFull: () => openCaptureOverlay('full'),
  toggleRecord: () => (isRecording() ? stopRecording() : startRecording({ kind: 'display' }, () => openCaptureOverlay('record'))),
  showMain: () => showMainWindow(),
  playPause: () => broadcast('player-command', 'playPause'),
  nextTrack: () => broadcast('player-command', 'next')
}

let lastFailures: HotkeyFailures = []
export const getHotkeyFailures = () => lastFailures

/** Re-registers every hotkey from settings. Returns the actions that could not be registered (taken by another app or invalid). */
export function registerHotkeys(hotkeys: Settings['hotkeys']): HotkeyFailures {
  globalShortcut.unregisterAll()
  const failures: HotkeyFailures = []
  for (const [action, accel] of Object.entries(hotkeys) as [HotkeyAction, string][]) {
    if (!accel) continue
    try {
      if (!globalShortcut.register(accel, actions[action])) failures.push(action)
    } catch {
      failures.push(action)
    }
  }
  lastFailures = failures
  return failures
}
