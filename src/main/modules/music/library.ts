import { app, dialog, ipcMain, nativeImage, shell } from 'electron'
import { createHash, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { readdir, readFile, stat } from 'node:fs/promises'
import { basename, dirname, extname, join } from 'node:path'
import { parseFile } from 'music-metadata'
import type { MusicLibrary, ScanProgress, Track } from '@shared/ipc-types'
import { broadcast } from '../../windows/common'

const AUDIO_EXT = new Set(['.mp3', '.flac', '.m4a', '.aac', '.ogg', '.oga', '.opus', '.wav', '.wma', '.ape', '.alac'])
const FOLDER_COVERS = ['cover.jpg', 'cover.png', 'folder.jpg', 'folder.png', 'front.jpg', 'front.png', 'album.jpg']

interface Stored extends MusicLibrary {
  /** path → mtime, to skip unchanged files on rescan */
  mtimes: Record<string, number>
}

const file = () => join(app.getPath('userData'), 'music.json')
export const coversDir = () => join(app.getPath('userData'), 'covers')
let lib: Stored | null = null
let progress: ScanProgress = { scanning: false, done: 0, total: 0 }
let saveTimer: NodeJS.Timeout | null = null

const hash = (s: string) => createHash('sha1').update(s).digest('hex').slice(0, 16)

function load(): Stored {
  if (lib) return lib
  try {
    if (existsSync(file())) {
      const s = JSON.parse(readFileSync(file(), 'utf8')) as Partial<Stored>
      lib = { folders: s.folders ?? [], tracks: s.tracks ?? [], playlists: s.playlists ?? [], liked: s.liked ?? [], mtimes: s.mtimes ?? {} }
      return lib
    }
  } catch (err) {
    console.error('[music] library unreadable, starting empty', err)
  }
  lib = { folders: [], tracks: [], playlists: [], liked: [], mtimes: {} }
  return lib
}

function save(now = false) {
  if (saveTimer) clearTimeout(saveTimer)
  const write = () => writeFileSync(file(), JSON.stringify(load()), 'utf8')
  if (now) write()
  else saveTimer = setTimeout(write, 400)
}

export function getMusic(): MusicLibrary {
  const { folders, tracks, playlists, liked } = load()
  return { folders, tracks, playlists, liked }
}

export const getTrack = (id: string) => load().tracks.find((t) => t.id === id)

function emit(patch: Partial<MusicLibrary>) {
  broadcast('music-changed', patch)
}

function setProgress(p: ScanProgress) {
  progress = p
  broadcast('music-scan', p)
}

async function walk(dir: string, out: string[], depth = 0) {
  if (depth > 12) return
  let entries
  try {
    entries = await readdir(dir, { withFileTypes: true })
  } catch {
    return
  }
  for (const e of entries) {
    if (e.name.startsWith('.') || e.name.startsWith('$')) continue
    const p = join(dir, e.name)
    if (e.isDirectory()) await walk(p, out, depth + 1)
    else if (e.isFile() && AUDIO_EXT.has(extname(e.name).toLowerCase())) out.push(p)
  }
}

/** Saves a cover image once per album (keyed by album + artist) and returns its id. */
function storeCover(key: string, data: Uint8Array): string | undefined {
  const id = hash(key)
  const target = join(coversDir(), `${id}.jpg`)
  if (existsSync(target)) return id
  const img = nativeImage.createFromBuffer(Buffer.from(data))
  if (img.isEmpty()) return undefined
  mkdirSync(coversDir(), { recursive: true })
  const { width } = img.getSize()
  writeFileSync(target, (width > 600 ? img.resize({ width: 600, quality: 'good' }) : img).toJPEG(86))
  return id
}

async function readTrack(path: string, mtime: number, folder: string): Promise<Track> {
  const id = hash(path.toLowerCase())
  const base: Track = { id, path, title: basename(path, extname(path)), artist: '未知歌手', album: '未知专辑', duration: 0, folder, addedAt: Date.now() }
  try {
    const meta = await parseFile(path, { skipCovers: false, duration: false })
    const c = meta.common
    const track: Track = {
      ...base,
      title: c.title?.trim() || base.title,
      artist: (c.artists?.join(' / ') || c.artist || c.albumArtist || '').trim() || base.artist,
      album: c.album?.trim() || base.album,
      duration: meta.format.duration ?? 0,
      trackNo: c.trackNumber ?? undefined,
      year: c.year ?? undefined
    }
    const pic = c.picture?.[0]
    const key = `${track.album}|${c.albumArtist ?? track.artist}`
    if (pic?.data?.length) track.cover = storeCover(key, pic.data)
    else {
      const folderCover = FOLDER_COVERS.map((f) => join(dirname(path), f)).find(existsSync)
      if (folderCover) track.cover = storeCover(key, await readFile(folderCover))
    }
    return track
  } catch {
    return base
  }
}

/** Incremental scan: unchanged files (same mtime) keep their entry, removed files drop out. */
export async function scan() {
  if (progress.scanning) return
  const l = load()
  setProgress({ scanning: true, done: 0, total: 0 })
  try {
    const found: { path: string; folder: string }[] = []
    for (const folder of l.folders) {
      const paths: string[] = []
      await walk(folder, paths)
      for (const p of paths) found.push({ path: p, folder })
    }
    const byPath = new Map(l.tracks.map((t) => [t.path, t]))
    const result: Track[] = []
    const todo: { path: string; folder: string; mtime: number }[] = []
    for (const f of found) {
      const mtime = (await stat(f.path).catch(() => null))?.mtimeMs ?? 0
      const old = byPath.get(f.path)
      if (old && l.mtimes[f.path] === mtime) result.push(old)
      else todo.push({ ...f, mtime })
    }
    setProgress({ scanning: true, done: 0, total: todo.length })
    let done = 0
    const queue = [...todo]
    const worker = async () => {
      for (let job = queue.shift(); job; job = queue.shift()) {
        const t = await readTrack(job.path, job.mtime, job.folder)
        const old = byPath.get(job.path)
        if (old) t.addedAt = old.addedAt
        result.push(t)
        l.mtimes[job.path] = job.mtime
        done++
        if (done % 10 === 0 || done === todo.length) setProgress({ scanning: true, done, total: todo.length })
      }
    }
    await Promise.all(Array.from({ length: 4 }, worker))
    const keep = new Set(result.map((t) => t.path))
    for (const p of Object.keys(l.mtimes)) if (!keep.has(p)) delete l.mtimes[p]
    result.sort((a, b) => a.artist.localeCompare(b.artist, 'zh') || a.album.localeCompare(b.album, 'zh') || (a.trackNo ?? 0) - (b.trackNo ?? 0) || a.title.localeCompare(b.title, 'zh'))
    l.tracks = result
    const ids = new Set(result.map((t) => t.id))
    l.liked = l.liked.filter((id) => ids.has(id))
    save(true)
    emit({ tracks: l.tracks, liked: l.liked })
  } finally {
    setProgress({ scanning: false, done: 0, total: 0 })
  }
}

function decodeText(buf: Buffer) {
  const utf8 = buf.toString('utf8')
  if (!utf8.includes('�')) return utf8.replace(/^﻿/, '')
  try {
    return new TextDecoder('gbk').decode(buf) // many Chinese .lrc files are GBK
  } catch {
    return utf8
  }
}

/** Lyrics from a same-name .lrc next to the file, or embedded tags. */
export async function getLyrics(id: string): Promise<string | null> {
  const t = getTrack(id)
  if (!t) return null
  const lrc = join(dirname(t.path), basename(t.path, extname(t.path)) + '.lrc')
  if (existsSync(lrc)) return decodeText(await readFile(lrc))
  try {
    const meta = await parseFile(t.path, { skipCovers: true })
    const l = meta.common.lyrics?.[0]
    if (!l) return null
    if (l.syncText?.length) {
      return l.syncText
        .map((s) => {
          const ms = s.timestamp ?? 0
          const m = Math.floor(ms / 60000)
          const sec = ((ms % 60000) / 1000).toFixed(2).padStart(5, '0')
          return `[${String(m).padStart(2, '0')}:${sec}]${s.text}`
        })
        .join('\n')
    }
    return l.text ?? null
  } catch {
    return null
  }
}

export function registerMusicIpc() {
  ipcMain.handle('music:get', () => getMusic())
  ipcMain.handle('music:progress', () => progress)
  ipcMain.handle('music:add-folder', async () => {
    const res = await dialog.showOpenDialog({ title: '添加音乐文件夹', properties: ['openDirectory', 'multiSelections'], defaultPath: app.getPath('music') })
    if (res.canceled) return
    const l = load()
    for (const p of res.filePaths) if (!l.folders.includes(p)) l.folders.push(p)
    save(true)
    emit({ folders: l.folders })
    await scan()
  })
  ipcMain.handle('music:remove-folder', async (_e, path: string) => {
    const l = load()
    l.folders = l.folders.filter((f) => f !== path)
    save(true)
    emit({ folders: l.folders })
    await scan()
  })
  ipcMain.handle('music:rescan', () => scan())
  ipcMain.handle('music:lyrics', (_e, id: string) => getLyrics(String(id)))
  ipcMain.handle('music:like', (_e, id: string, liked: boolean) => {
    const l = load()
    l.liked = l.liked.filter((x) => x !== id)
    if (liked && getTrack(id)) l.liked.unshift(id)
    save()
    emit({ liked: l.liked })
  })
  ipcMain.handle('music:pl-create', (_e, name: string, ids?: string[]) => {
    const l = load()
    const id = randomUUID()
    l.playlists.push({ id, name: String(name || '新建歌单').slice(0, 60), trackIds: Array.isArray(ids) ? ids.filter((x) => getTrack(x)) : [] })
    save()
    emit({ playlists: l.playlists })
    return id
  })
  ipcMain.handle('music:pl-rename', (_e, id: string, name: string) => {
    const p = load().playlists.find((x) => x.id === id)
    if (p && typeof name === 'string' && name.trim()) p.name = name.trim().slice(0, 60)
    save()
    emit({ playlists: load().playlists })
  })
  ipcMain.handle('music:pl-delete', (_e, id: string) => {
    const l = load()
    l.playlists = l.playlists.filter((x) => x.id !== id)
    save()
    emit({ playlists: l.playlists })
  })
  ipcMain.handle('music:pl-add', (_e, id: string, ids: string[]) => {
    const p = load().playlists.find((x) => x.id === id)
    if (!p || !Array.isArray(ids)) return
    for (const t of ids) if (getTrack(t) && !p.trackIds.includes(t)) p.trackIds.push(t)
    save()
    emit({ playlists: load().playlists })
  })
  ipcMain.handle('music:pl-remove', (_e, id: string, ids: string[]) => {
    const p = load().playlists.find((x) => x.id === id)
    if (!p || !Array.isArray(ids)) return
    p.trackIds = p.trackIds.filter((t) => !ids.includes(t))
    save()
    emit({ playlists: load().playlists })
  })
  ipcMain.on('music:reveal', (_e, id: string) => {
    const t = getTrack(String(id))
    if (t) shell.showItemInFolder(t.path)
  })
}

/** Initial incremental scan shortly after start, so launch isn't slowed down. */
export function initMusic() {
  registerMusicIpc()
  if (load().folders.length) setTimeout(() => scan(), 3000)
}
