import { app, clipboard, dialog, ipcMain, nativeTheme, shell } from 'electron'
import { existsSync, readdirSync, rmSync, statSync } from 'node:fs'
import { isAbsolute, join, relative } from 'node:path'
import type { CaptureAction, CaptureFinish, CaptureItemAction, CaptureMode, RecordTarget, Settings, ThemeMode } from '@shared/ipc-types'
import { getSettings, updateSettings } from './store'
import { registerHotkeys } from './hotkeys'
import { broadcast, getSystemInfo } from './windows/common'
import { closeCaptureOverlay, finishCapture, getOverlayFrame, openCaptureOverlay, showOverlay } from './windows/captureOverlay'
import { listCaptures } from './modules/capture/history'
import { coversDir } from './modules/music/library'
import { captureItemAction } from './modules/capture/output'
import { ocrImage, translateText } from './modules/capture/ocr'
import { registerPinIpc } from './modules/capture/pin'
import { registerRecordIpc, startRecording } from './modules/record/recorder'
import { showMainWindow } from './windows/mainWindow'

const THEMES: ThemeMode[] = ['light', 'dark', 'system']
const MODES: CaptureMode[] = ['region', 'window', 'full', 'record']
const ACTIONS: CaptureAction[] = ['copy', 'save', 'pin', 'record']
const ITEM_ACTIONS: CaptureItemAction[] = ['copy', 'pin', 'open', 'reveal', 'delete']
const MAX_PNG_BYTES = 256 * 1024 * 1024

export function applySettingsSideEffects(s: Settings) {
  nativeTheme.themeSource = s.theme
  if (app.isPackaged) app.setLoginItemSettings({ openAtLogin: s.launchAtStartup })
}

export function registerIpc() {
  ipcMain.handle('settings:get', () => getSettings())

  ipcMain.handle('settings:set', (_e, patch: Partial<Settings>) => {
    // Validate what crosses the trust boundary before persisting it.
    if (patch.theme && !THEMES.includes(patch.theme)) throw new Error('invalid theme')
    if (patch.captureFormat && !['png', 'jpg'].includes(patch.captureFormat)) throw new Error('invalid format')
    if (patch.profile) {
      const cur = getSettings().profile
      const { name, avatar } = patch.profile
      patch.profile = {
        name: typeof name === 'string' ? name.trim().slice(0, 24) : cur.name,
        avatar:
          avatar === null ? null : typeof avatar === 'string' && /^data:image\/(png|jpeg|webp);base64,/.test(avatar) && avatar.length < 400_000 ? avatar : cur.avatar
      }
    }
    if (patch.appearance) {
      const a = patch.appearance
      const clamp = (v: unknown, lo: number, hi: number, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d)
      const cur = getSettings().appearance
      patch.appearance = {
        colorPrimary: typeof a.colorPrimary === 'string' && /^#[0-9a-f]{6}$/i.test(a.colorPrimary) ? a.colorPrimary : cur.colorPrimary,
        borderRadius: clamp(a.borderRadius, 0, 20, cur.borderRadius),
        fontSize: clamp(a.fontSize, 12, 18, cur.fontSize),
        fontWeight: Math.round(clamp(a.fontWeight, 200, 600, cur.fontWeight) / 50) * 50,
        iconStroke: clamp(a.iconStroke, 1, 2.5, cur.iconStroke),
        compact: typeof a.compact === 'boolean' ? a.compact : cur.compact
      }
    }
    if (patch.captureDir !== undefined && (typeof patch.captureDir !== 'string' || !isAbsolute(patch.captureDir))) throw new Error('invalid dir')
    const settings = updateSettings(patch)
    applySettingsSideEffects(settings)
    const hotkeyFailures = patch.hotkeys ? registerHotkeys(settings.hotkeys) : []
    broadcast('settings-changed', settings)
    return { settings, hotkeyFailures }
  })

  ipcMain.handle('system:info', () => getSystemInfo())

  ipcMain.on('capture:start', (_e, mode: CaptureMode, delayMs?: number) => {
    if (!MODES.includes(mode)) return
    openCaptureOverlay(mode, Math.min(Math.max(Number(delayMs) || 0, 0), 10_000))
  })
  ipcMain.on('capture:close', () => closeCaptureOverlay())
  ipcMain.handle('capture:frame', (e) => getOverlayFrame(e.sender.id))
  ipcMain.on('capture:ready', (e) => showOverlay(e.sender.id))
  ipcMain.on('capture:finish', (e, result: CaptureFinish) => {
    const r = result?.rect
    if (!result || !ACTIONS.includes(result.action) || !(result.png instanceof Uint8Array)) return
    if (result.png.byteLength > MAX_PNG_BYTES || !r || ![r.x, r.y, r.width, r.height].every(Number.isFinite)) return
    finishCapture(e.sender.id, result)
  })
  ipcMain.on('clipboard:text', (_e, text: string) => {
    if (typeof text === 'string' && text.length < 10_000) clipboard.writeText(text)
  })
  ipcMain.handle('capture:list', () => listCaptures())
  ipcMain.handle('capture:item', (_e, id: string, action: CaptureItemAction) => {
    if (typeof id === 'string' && ITEM_ACTIONS.includes(action)) return captureItemAction(id, action)
  })
  ipcMain.handle('capture:ocr', (_e, png: Uint8Array) => {
    if (!(png instanceof Uint8Array) || png.byteLength > MAX_PNG_BYTES) throw new Error('无效图片数据')
    return ocrImage(png)
  })
  ipcMain.handle('capture:translate', (_e, text: string, to?: string) => {
    if (typeof text !== 'string' || text.length > 20_000) throw new Error('文本过长')
    return translateText(text, typeof to === 'string' ? to : undefined)
  })
  ipcMain.handle('dialog:folder', async (e, defaultPath?: string) => {
    const { BrowserWindow } = await import('electron')
    const owner = BrowserWindow.fromWebContents(e.sender)
    const opts = { properties: ['openDirectory', 'createDirectory'] as ('openDirectory' | 'createDirectory')[], defaultPath: typeof defaultPath === 'string' ? defaultPath : undefined }
    const res = owner ? await dialog.showOpenDialog(owner, opts) : await dialog.showOpenDialog(opts)
    return res.canceled ? null : res.filePaths[0] ?? null
  })
  registerPinIpc()
  ipcMain.on('record:start', (_e, target: RecordTarget) => {
    const t: RecordTarget =
      target?.kind === 'window' && typeof target.sourceId === 'string'
        ? { kind: 'window', sourceId: target.sourceId, name: String(target.name ?? '') }
        : target?.kind === 'region'
          ? { kind: 'region' }
          : { kind: 'display', displayId: Number(target?.kind === 'display' ? target.displayId : NaN) || undefined }
    startRecording(t, () => openCaptureOverlay('record'))
  })
  registerRecordIpc()
  ipcMain.on('shell:reveal', (_e, path: string) => {
    // Only folders the app manages may be opened from the renderer.
    const s = getSettings()
    if (typeof path !== 'string' || !isAbsolute(path)) return
    const inside = [s.captureDir, s.recordDir].some((root) => {
      const rel = relative(root, path)
      return !rel.startsWith('..') && !isAbsolute(rel)
    })
    if (inside) existsSync(path) ? shell.openPath(path) : shell.openPath(s.captureDir)
  })
  // Covers are re-extracted on the next scan; capture thumbnails are kept (they belong to history).
  ipcMain.handle('cache:size', () => dirSize(coversDir()))
  ipcMain.handle('cache:clear', () => {
    const size = dirSize(coversDir())
    rmSync(coversDir(), { recursive: true, force: true })
    return size
  })
  ipcMain.on('window:show-page', (_e, path: string) => {
    if (typeof path === 'string' && path.startsWith('/')) showMainWindow(path)
  })
}

function dirSize(dir: string): number {
  if (!existsSync(dir)) return 0
  let total = 0
  for (const f of readdirSync(dir)) {
    try {
      total += statSync(join(dir, f)).size
    } catch {
      /* removed meanwhile */
    }
  }
  return total
}
