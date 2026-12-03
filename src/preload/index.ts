import { contextBridge, ipcRenderer } from 'electron'
import type { MainEvents, SuxinApi } from '@shared/ipc-types'

const allowedEvents: (keyof MainEvents)[] = [
  'navigate',
  'system-changed',
  'settings-changed',
  'player-command',
  'captures-changed',
  'capture-start',
  'capture-reset',
  'record-status',
  'record-command',
  'wallpapers-changed',
  'wallpaper-config',
  'music-changed',
  'music-scan',
  'ssh-data',
  'ssh-status',
  'obs-status',
  'pin-text',
  'mail-accounts'
]

const invoke = (channel: string, ...args: unknown[]) => ipcRenderer.invoke(channel, ...args)
const send = (channel: string, ...args: unknown[]) => ipcRenderer.send(channel, ...args)

const api: SuxinApi = {
  getSettings: () => invoke('settings:get'),
  setSettings: (patch) => invoke('settings:set', patch),
  getSystemInfo: () => invoke('system:info'),
  showPage: (path) => send('window:show-page', path),
  copyText: (text) => send('clipboard:text', text),
  pickFolder: (defaultPath) => invoke('dialog:folder', defaultPath),
  revealPath: (path) => send('shell:reveal', path),
  clearCache: () => invoke('cache:clear'),
  cacheSize: () => invoke('cache:size'),

  startCapture: (mode, delayMs) => send('capture:start', mode, delayMs),
  closeCapture: () => send('capture:close'),
  getCaptureFrame: () => invoke('capture:frame'),
  captureReady: () => send('capture:ready'),
  finishCapture: (result) => send('capture:finish', result),
  listCaptures: () => invoke('capture:list'),
  captureItemAction: (id, action) => invoke('capture:item', id, action),
  ocrImage: (png) => invoke('capture:ocr', png),
  translateText: (text, to) => invoke('capture:translate', text, to),

  getPinImage: () => invoke('pin:image'),
  pinMove: (x, y) => send('pin:move', x, y),
  pinZoom: (factor, ax, ay) => send('pin:zoom', factor, ax, ay),
  pinOpacity: (delta) => send('pin:opacity', delta),
  pinMenu: () => send('pin:menu'),
  pinClose: () => send('pin:close'),

  listWindowSources: () => invoke('record:sources'),
  startRecording: (target) => send('record:start', target),
  recordCommand: (cmd) => send('record:command', cmd),
  getRecordStatus: () => invoke('record:status'),
  getRecordSession: () => invoke('rec:session'),
  recBegin: (mime) => invoke('rec:begin', mime),
  recChunk: (data) => send('rec:chunk', data),
  recEnd: (info) => invoke('rec:end', info),
  recFailed: (message) => send('rec:failed', message),
  recPhase: (phase) => send('rec:phase', phase),

  getWallpapers: () => invoke('wp:get'),
  addWallpapers: (kind, url) => invoke('wp:add', kind, url),
  removeWallpaper: (id) => invoke('wp:remove', id),
  updateWallpaper: (id, patch) => invoke('wp:update', id, patch),
  applyWallpaper: (displayId, id) => invoke('wp:apply', displayId, id),
  setWallpaperOptions: (patch) => invoke('wp:options', patch),
  getWallpaperConfig: () => invoke('wp:config'),

  getMusic: () => invoke('music:get'),
  getScanProgress: () => invoke('music:progress'),
  addMusicFolder: () => invoke('music:add-folder'),
  removeMusicFolder: (path) => invoke('music:remove-folder', path),
  rescanMusic: () => invoke('music:rescan'),
  getLyrics: (id) => invoke('music:lyrics', id),
  setLiked: (id, liked) => invoke('music:like', id, liked),
  createPlaylist: (name, ids) => invoke('music:pl-create', name, ids),
  renamePlaylist: (id, name) => invoke('music:pl-rename', id, name),
  deletePlaylist: (id) => invoke('music:pl-delete', id),
  addToPlaylist: (id, ids) => invoke('music:pl-add', id, ids),
  removeFromPlaylist: (id, ids) => invoke('music:pl-remove', id, ids),
  revealTrack: (id) => send('music:reveal', id),

  sshListProfiles: () => invoke('ssh:profiles'),
  sshSaveProfile: (profile) => invoke('ssh:save-profile', profile),
  sshRemoveProfile: (id) => invoke('ssh:remove-profile', id),
  sshPickKey: () => invoke('ssh:pick-key'),
  sshConnect: (opts) => invoke('ssh:connect', opts),
  sshWrite: (id, data) => send('ssh:write', id, data),
  sshResize: (id, cols, rows) => send('ssh:resize', id, cols, rows),
  sshDisconnect: (id) => send('ssh:disconnect', id),

  obsStatus: () => invoke('obs:status'),
  obsConnect: (opts) => invoke('obs:connect', opts),
  obsDisconnect: () => invoke('obs:disconnect'),
  obsSetScene: (scene) => invoke('obs:scene', scene),
  obsRecord: (action) => invoke('obs:record', action),

  mailListAccounts: () => invoke('mail:accounts'),
  mailAddAccount: (input) => invoke('mail:add', input),
  mailRemoveAccount: (id) => invoke('mail:remove', id),
  mailListFolders: (accountId) => invoke('mail:folders', accountId),
  mailListMessages: (accountId, folder, page) => invoke('mail:messages', accountId, folder, page),
  mailGetMessage: (accountId, folder, uid) => invoke('mail:message', accountId, folder, uid),
  mailSetFlags: (accountId, folder, uid, patch) => invoke('mail:flags', accountId, folder, uid, patch),
  mailDeleteMessage: (accountId, folder, uid) => invoke('mail:delete', accountId, folder, uid),
  mailSend: (input) => invoke('mail:send', input),
  mailSaveAttachment: (accountId, folder, uid, index) => invoke('mail:attachment', accountId, folder, uid, index),

  on: (channel, listener) => {
    if (!allowedEvents.includes(channel)) return () => {}
    const wrapped = (_e: Electron.IpcRendererEvent, payload: MainEvents[typeof channel]) => listener(payload)
    ipcRenderer.on(channel, wrapped)
    return () => ipcRenderer.removeListener(channel, wrapped)
  }
}

contextBridge.exposeInMainWorld('suxin', api)
