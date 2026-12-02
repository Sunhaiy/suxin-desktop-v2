import { app } from 'electron'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { Settings } from '@shared/ipc-types'

function defaults(): Settings {
  const pictures = app.getPath('pictures')
  const videos = app.getPath('videos')
  return {
    theme: 'dark',
    profile: { name: '', avatar: null },
    appearance: { colorPrimary: '#00f268', borderRadius: 8, fontSize: 14, fontWeight: 400, iconStroke: 1.5, compact: false },
    closeToTray: true,
    launchAtStartup: false,
    captureDir: join(pictures, '素心截图'),
    recordDir: join(videos, '素心录屏'),
    captureFormat: 'png',
    autoSave: true,
    record: { fps: 30, quality: 'high', format: 'mp4', systemAudio: true, mic: false, countdown: true },
    hotkeys: {
      captureRegion: 'Ctrl+Shift+A',
      captureFull: 'Ctrl+Shift+F',
      toggleRecord: 'Ctrl+Shift+R',
      showMain: 'Ctrl+Shift+S',
      playPause: 'Ctrl+Alt+P',
      nextTrack: 'Ctrl+Alt+Right'
    }
  }
}

const file = () => join(app.getPath('userData'), 'settings.json')
let cache: Settings | null = null

export function getSettings(): Settings {
  if (cache) return cache
  const base = defaults()
  try {
    if (existsSync(file())) {
      const saved = JSON.parse(readFileSync(file(), 'utf8')) as Partial<Settings>
      cache = { ...base, ...saved, appearance: { ...base.appearance, ...saved.appearance }, profile: { ...base.profile, ...saved.profile }, record: { ...base.record, ...saved.record }, hotkeys: { ...base.hotkeys, ...saved.hotkeys } }
      return cache
    }
  } catch (err) {
    console.error('[store] failed to read settings, using defaults', err)
  }
  cache = base
  return cache
}

export function updateSettings(patch: Partial<Settings>): Settings {
  const current = getSettings()
  cache = { ...current, ...patch, appearance: { ...current.appearance, ...patch.appearance }, profile: { ...current.profile, ...patch.profile }, record: { ...current.record, ...patch.record }, hotkeys: { ...current.hotkeys, ...patch.hotkeys } }
  mkdirSync(dirname(file()), { recursive: true })
  writeFileSync(file(), JSON.stringify(cache, null, 2), 'utf8')
  return cache
}
