export type ThemeMode = 'light' | 'dark' | 'system'

export type HotkeyAction =
  | 'captureRegion'
  | 'captureFull'
  | 'toggleRecord'
  | 'showMain'
  | 'playPause'
  | 'nextTrack'

/** 'record' = pick a region to record instead of capturing it. */
export type CaptureMode = 'region' | 'window' | 'full' | 'record'

export interface RecordSettings {
  fps: 30 | 60
  quality: 'high' | 'medium' | 'low'
  format: 'mp4' | 'webm'
  systemAudio: boolean
  mic: boolean
  countdown: boolean
}

/** Look of the UI. Everything here maps onto Ant Design tokens, except iconStroke (Hugeicons). */
export interface Appearance {
  colorPrimary: string
  borderRadius: number
  fontSize: number
  /** 200–600, needs the bundled variable font to render every step. */
  fontWeight: number
  iconStroke: number
  compact: boolean
}

export interface Profile {
  name: string
  /** Small square image as a data URL, or null for the initial-letter avatar. */
  avatar: string | null
}

export interface Settings {
  theme: ThemeMode
  appearance: Appearance
  profile: Profile
  closeToTray: boolean
  launchAtStartup: boolean
  captureDir: string
  recordDir: string
  captureFormat: 'png' | 'jpg'
  /** Keep every finished capture as a file in captureDir (this is the history on the Capture page). */
  autoSave: boolean
  record: RecordSettings
  hotkeys: Record<HotkeyAction, string>
}

export interface DisplayInfo {
  id: number
  label: string
  primary: boolean
  bounds: { x: number; y: number; width: number; height: number }
  scaleFactor: number
}

export interface SystemInfo {
  accentColor: string // #RRGGBB
  shouldUseDarkColors: boolean
  displays: DisplayInfo[]
  version: string
  hotkeyFailures: HotkeyAction[]
}

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

/* ---------------- Screenshot ---------------- */

/** Frozen frame of one display, sent to that display's overlay. Pixels are BGRA, physical resolution. */
export interface CaptureFrame {
  width: number
  height: number
  scale: number
  data: Uint8Array
  /** Visible top-level windows in z-order (topmost first), in overlay CSS px. */
  windows: Rect[]
}

export type CaptureAction = 'copy' | 'save' | 'pin' | 'record'

export interface CaptureFinish {
  action: CaptureAction
  /** Empty for 'record'. */
  png: Uint8Array
  /** Selection in overlay CSS px, used to place a pinned image exactly where it was captured. */
  rect: Rect
}

/** One entry of the shared screenshot + recording history. */
export interface CaptureItem {
  id: string
  kind: 'image' | 'video'
  name: string
  path: string
  width: number
  height: number
  size: number
  createdAt: number
  pinned: boolean
  /** Seconds, videos only. */
  duration?: number
}

export type CaptureItemAction = 'copy' | 'pin' | 'open' | 'reveal' | 'delete'

export interface PinImage {
  png: Uint8Array
  width: number
  height: number
}

/* ---------------- Recording ---------------- */

export type RecordTarget = { kind: 'display'; displayId?: number } | { kind: 'region' } | { kind: 'window'; sourceId: string; name: string }

export interface WindowSource {
  id: string
  name: string
  thumbnail: string // data URL
}

/** Everything the recorder window needs to start. Crop is in physical pixels of the captured stream. */
export interface RecordSession {
  label: string
  settings: RecordSettings
  crop: Rect | null
  /** desktopCapturer id of the screen/window to record. */
  sourceId: string
  /** Physical size of the display, upper bound for the capture resolution. */
  maxWidth: number
  maxHeight: number
}

export type RecordPhase = 'idle' | 'countdown' | 'recording' | 'paused' | 'saving'

export interface RecordStatus {
  phase: RecordPhase
  label?: string
  error?: string
}

/* ---------------- Wallpaper ---------------- */

export type WallpaperType = 'video' | 'web' | 'image'
export type WallpaperFit = 'cover' | 'contain' | 'fill' | 'center'

export interface WallpaperProps {
  fit: WallpaperFit
  volume: number // 0–100
  muted: boolean
  speed: number
  /** Minutes between images, image slideshows only. */
  interval: number
}

export interface WallpaperItem {
  id: string
  name: string
  type: WallpaperType
  /** Video file, HTML file, http(s) URL, or the folder of a slideshow. */
  source: string
  /** Slideshow images (absolute paths). */
  images?: string[]
  builtin?: boolean
  props: WallpaperProps
  createdAt: number
}

export interface WallpaperState {
  items: WallpaperItem[]
  /** displayId → wallpaper id */
  assign: Record<string, string>
  paused: boolean
  /** Why playback is paused automatically right now, if it is. */
  autoPaused: 'fullscreen' | 'battery' | null
  pauseOnFullscreen: boolean
  pauseOnBattery: boolean
  /** False when the desktop host window could not be found (wallpapers can't be shown). */
  supported: boolean
}

export interface WallpaperConfig {
  item: WallpaperItem | null
  paused: boolean
}

/* ---------------- Music ---------------- */

export interface Track {
  id: string
  path: string
  title: string
  artist: string
  album: string
  duration: number
  trackNo?: number
  year?: number
  /** Cover image id, served at suxin://cover/<id>. */
  cover?: string
  folder: string
  addedAt: number
}

export interface Playlist {
  id: string
  name: string
  trackIds: string[]
}

export interface MusicLibrary {
  folders: string[]
  tracks: Track[]
  playlists: Playlist[]
  liked: string[]
}

export interface ScanProgress {
  scanning: boolean
  done: number
  total: number
}

/* ---------------- Cloud / SSH ---------------- */

export type SshAuthType = 'password' | 'key'

export interface SshProfile {
  id: string
  name: string
  host: string
  port: number
  username: string
  authType: SshAuthType
  password?: string
  privateKeyPath?: string
}

export interface SshConnectInput {
  host: string
  port: number
  username: string
  authType: SshAuthType
  password?: string
  privateKeyPath?: string
  passphrase?: string
  cols?: number
  rows?: number
}

/* ---------------- OBS ---------------- */

export interface ObsStatus {
  connected: boolean
  url: string
  recording: boolean
  paused: boolean
  scenes: string[]
  currentScene: string | null
  error?: string
}

/* ---------------- Mail ---------------- */

export type MailProvider = 'gmail' | 'outlook' | 'qq' | 'custom'

export interface MailAccount {
  id: string
  provider: MailProvider
  name: string
  email: string
  imapHost: string
  imapPort: number
  smtpHost: string
  smtpPort: number
  smtpSecure: boolean
}

export interface MailAccountInput {
  provider: MailProvider
  name?: string
  email: string
  password: string
  imapHost?: string
  imapPort?: number
  smtpHost?: string
  smtpPort?: number
  smtpSecure?: boolean
}

export interface MailFolder {
  path: string
  name: string
  specialUse?: string
  unread: number
  total: number
}

export interface MailSummary {
  uid: number
  subject: string
  from: string
  date: number
  seen: boolean
  flagged: boolean
  hasAttachments: boolean
}

export interface MailAttachment {
  index: number
  filename: string
  contentType: string
  size: number
}

export interface MailDetail extends MailSummary {
  to: string
  cc?: string
  html?: string
  text?: string
  attachments: MailAttachment[]
}

export interface MailSendInput {
  accountId: string
  to: string
  cc?: string
  subject: string
  text: string
}

/* ---------------- IPC surface ---------------- */

/** Result of (re)registering global hotkeys: actions whose accelerator failed to register. */
export type HotkeyFailures = HotkeyAction[]

/** Events pushed from main to renderer. */
export interface MainEvents {
  navigate: string
  'system-changed': SystemInfo
  'settings-changed': Settings
  'player-command': 'playPause' | 'next' | 'prev'
  'captures-changed': CaptureItem[]
  'capture-start': { mode: CaptureMode; active: boolean; frame: CaptureFrame }
  'capture-reset': null
  'record-status': RecordStatus
  /** Sent to the recorder window. */
  'record-command': 'stop' | 'cancel' | 'pause' | 'resume' | 'toggleMic'
  'wallpapers-changed': WallpaperState
  /** Sent to a wallpaper host window. */
  'wallpaper-config': WallpaperConfig
  'music-changed': Partial<MusicLibrary>
  'music-scan': ScanProgress
  'ssh-data': { id: string; data: string }
  'ssh-status': { id: string; status: 'connected' | 'closed' | 'error'; message?: string }
  'obs-status': ObsStatus
  'pin-text': { title: string; text: string }
  'mail-accounts': MailAccount[]
}

/** API exposed on window.suxin by the preload script. */
export interface SuxinApi {
  getSettings(): Promise<Settings>
  setSettings(patch: Partial<Settings>): Promise<{ settings: Settings; hotkeyFailures: HotkeyFailures }>
  getSystemInfo(): Promise<SystemInfo>
  showPage(path: string): void
  copyText(text: string): void
  pickFolder(defaultPath?: string): Promise<string | null>
  revealPath(path: string): void
  clearCache(): Promise<number>
  cacheSize(): Promise<number>

  // screenshot
  startCapture(mode: CaptureMode, delayMs?: number): void
  closeCapture(): void
  getCaptureFrame(): Promise<CaptureFrame | null>
  captureReady(): void
  finishCapture(result: CaptureFinish): void
  listCaptures(): Promise<CaptureItem[]>
  captureItemAction(id: string, action: CaptureItemAction): Promise<void>
  ocrImage(png: Uint8Array): Promise<string>
  translateText(text: string, to?: string): Promise<string>

  // pinned image window
  getPinImage(): Promise<PinImage | null>
  pinMove(x: number, y: number): void
  pinZoom(factor: number, anchorX: number, anchorY: number): void
  pinOpacity(delta: number): void
  pinMenu(): void
  pinClose(): void

  // recording (main window)
  listWindowSources(): Promise<WindowSource[]>
  startRecording(target: RecordTarget): void
  recordCommand(cmd: MainEvents['record-command']): void
  getRecordStatus(): Promise<RecordStatus>
  // recording (recorder window)
  getRecordSession(): Promise<RecordSession | null>
  recBegin(mime: string): Promise<boolean>
  recChunk(data: Uint8Array): void
  recEnd(info: { durationMs: number; width: number; height: number; thumb: Uint8Array | null }): Promise<void>
  recFailed(message: string): void
  recPhase(phase: RecordPhase): void

  // wallpaper (main window)
  getWallpapers(): Promise<WallpaperState>
  addWallpapers(kind: 'files' | 'folder' | 'url', url?: string): Promise<WallpaperItem[]>
  removeWallpaper(id: string): Promise<void>
  updateWallpaper(id: string, patch: { name?: string; props?: Partial<WallpaperProps> }): Promise<void>
  applyWallpaper(displayId: number, id: string | null): Promise<void>
  setWallpaperOptions(patch: Partial<Pick<WallpaperState, 'paused' | 'pauseOnFullscreen' | 'pauseOnBattery'>>): Promise<void>
  // wallpaper (host window)
  getWallpaperConfig(): Promise<WallpaperConfig | null>

  // music
  getMusic(): Promise<MusicLibrary>
  getScanProgress(): Promise<ScanProgress>
  addMusicFolder(): Promise<void>
  removeMusicFolder(path: string): Promise<void>
  rescanMusic(): Promise<void>
  getLyrics(trackId: string): Promise<string | null>
  setLiked(trackId: string, liked: boolean): Promise<void>
  createPlaylist(name: string, trackIds?: string[]): Promise<string>
  renamePlaylist(id: string, name: string): Promise<void>
  deletePlaylist(id: string): Promise<void>
  addToPlaylist(id: string, trackIds: string[]): Promise<void>
  removeFromPlaylist(id: string, trackIds: string[]): Promise<void>
  revealTrack(trackId: string): void

  // cloud / ssh
  sshListProfiles(): Promise<SshProfile[]>
  sshSaveProfile(profile: Omit<SshProfile, 'id'> & { id?: string }): Promise<SshProfile[]>
  sshRemoveProfile(id: string): Promise<SshProfile[]>
  sshPickKey(): Promise<string | null>
  sshConnect(opts: SshConnectInput): Promise<string>
  sshWrite(id: string, data: string): void
  sshResize(id: string, cols: number, rows: number): void
  sshDisconnect(id: string): void

  // obs
  obsStatus(): Promise<ObsStatus>
  obsConnect(opts: { url?: string; password?: string }): Promise<ObsStatus>
  obsDisconnect(): Promise<ObsStatus>
  obsSetScene(scene: string): Promise<ObsStatus>
  obsRecord(action: 'start' | 'stop' | 'pause' | 'resume'): Promise<ObsStatus>

  // mail
  mailListAccounts(): Promise<MailAccount[]>
  mailAddAccount(input: MailAccountInput): Promise<MailAccount[]>
  mailRemoveAccount(id: string): Promise<MailAccount[]>
  mailListFolders(accountId: string): Promise<MailFolder[]>
  mailListMessages(accountId: string, folder: string, page?: number): Promise<{ items: MailSummary[]; total: number }>
  mailGetMessage(accountId: string, folder: string, uid: number): Promise<MailDetail | null>
  mailSetFlags(accountId: string, folder: string, uid: number, patch: { seen?: boolean; flagged?: boolean }): Promise<void>
  mailDeleteMessage(accountId: string, folder: string, uid: number): Promise<void>
  mailSend(input: MailSendInput): Promise<void>
  mailSaveAttachment(accountId: string, folder: string, uid: number, index: number): Promise<string | null>

  on<K extends keyof MainEvents>(channel: K, listener: (payload: MainEvents[K]) => void): () => void
}
