import { app, ipcMain } from 'electron'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import OBSWebSocket from 'obs-websocket-js'
import type { ObsStatus } from '@shared/ipc-types'
import { broadcast } from '../../windows/common'

interface ObsConfig {
  url: string
  password?: string
}

const configFile = () => join(app.getPath('userData'), 'obs.json')
let cfg: ObsConfig | null = null
const obs = new OBSWebSocket()

let state: ObsStatus = {
  connected: false,
  url: 'ws://127.0.0.1:4455',
  recording: false,
  paused: false,
  scenes: [],
  currentScene: null
}

function loadConfig(): ObsConfig {
  if (cfg) return cfg
  try {
    if (existsSync(configFile())) {
      const parsed = JSON.parse(readFileSync(configFile(), 'utf8')) as Partial<ObsConfig>
      cfg = { url: parsed.url || 'ws://127.0.0.1:4455', password: parsed.password }
      state.url = cfg.url
      return cfg
    }
  } catch {
    /* ignore */
  }
  cfg = { url: 'ws://127.0.0.1:4455' }
  return cfg
}

function saveConfig(next: ObsConfig) {
  cfg = next
  writeFileSync(configFile(), JSON.stringify(next, null, 2), 'utf8')
}

function push(patch: Partial<ObsStatus>) {
  state = { ...state, ...patch }
  broadcast('obs-status', state)
  return state
}

async function refreshState(): Promise<ObsStatus> {
  if (!state.connected) return state
  try {
    const [sceneRes, recRes] = await Promise.all([obs.call('GetSceneList'), obs.call('GetRecordStatus')])
    const scenes = (sceneRes.scenes as { sceneName: string }[]).map((s) => s.sceneName).reverse()
    return push({
      scenes,
      currentScene: (sceneRes.currentProgramSceneName as string) ?? null,
      recording: Boolean(recRes.outputActive),
      paused: Boolean(recRes.outputPaused),
      error: undefined
    })
  } catch (err) {
    return push({ error: err instanceof Error ? err.message : String(err) })
  }
}

export async function connectObs(opts: { url?: string; password?: string }): Promise<ObsStatus> {
  const prev = loadConfig()
  const url = (opts.url ?? prev.url).trim() || 'ws://127.0.0.1:4455'
  const password = opts.password !== undefined ? opts.password : prev.password
  saveConfig({ url, password })
  try {
    await obs.disconnect().catch(() => {})
    await obs.connect(url, password || undefined)
    push({ connected: true, url, error: undefined })
    return await refreshState()
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    return push({ connected: false, url, recording: false, paused: false, scenes: [], currentScene: null, error: msg })
  }
}

export async function disconnectObs(): Promise<ObsStatus> {
  await obs.disconnect().catch(() => {})
  return push({ connected: false, recording: false, paused: false, scenes: [], currentScene: null, error: undefined })
}

export function initObs() {
  const c = loadConfig()
  state.url = c.url

  obs.on('ConnectionClosed', () => {
    if (state.connected) push({ connected: false, recording: false, paused: false, scenes: [], currentScene: null })
  })
  obs.on('CurrentProgramSceneChanged', ({ sceneName }) => {
    push({ currentScene: sceneName })
  })
  obs.on('RecordStateChanged', ({ outputActive, outputState }) => {
    push({ recording: outputActive, paused: outputState === 'OBS_WEBSOCKET_OUTPUT_PAUSED' })
  })

  ipcMain.handle('obs:status', () => (state.connected ? refreshState() : state))
  ipcMain.handle('obs:connect', (_e, opts: { url?: string; password?: string }) => connectObs(opts ?? {}))
  ipcMain.handle('obs:disconnect', () => disconnectObs())
  ipcMain.handle('obs:scene', async (_e, sceneName: string) => {
    if (!state.connected) throw new Error('未连接到 OBS')
    await obs.call('SetCurrentProgramScene', { sceneName })
    return refreshState()
  })
  ipcMain.handle('obs:record', async (_e, action: 'start' | 'stop' | 'pause' | 'resume') => {
    if (!state.connected) throw new Error('未连接到 OBS')
    if (action === 'start') await obs.call('StartRecord')
    else if (action === 'stop') await obs.call('StopRecord')
    else if (action === 'pause') await obs.call('PauseRecord')
    else if (action === 'resume') await obs.call('ResumeRecord')
    return refreshState()
  })
}

export function shutdownObs() {
  obs.disconnect().catch(() => {})
}
