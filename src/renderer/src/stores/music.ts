import { useEffect } from 'react'
import { create } from 'zustand'
import type { MusicLibrary, ScanProgress, Track } from '@shared/ipc-types'

interface MusicState extends MusicLibrary {
  loaded: boolean
  scan: ScanProgress
  byId: Map<string, Track>
}

const index = (tracks: Track[]) => new Map(tracks.map((t) => [t.id, t]))

export const useMusic = create<MusicState>(() => ({
  folders: [],
  tracks: [],
  playlists: [],
  liked: [],
  loaded: false,
  scan: { scanning: false, done: 0, total: 0 },
  byId: new Map()
}))

let started = false

/** Loads the library once per window and keeps it in sync with main. */
export function initMusicStore() {
  if (started) return
  started = true
  Promise.all([window.suxin.getMusic(), window.suxin.getScanProgress()]).then(([lib, scan]) =>
    useMusic.setState({ ...lib, scan, loaded: true, byId: index(lib.tracks) })
  )
  window.suxin.on('music-changed', (patch) => useMusic.setState(patch.tracks ? { ...patch, byId: index(patch.tracks) } : patch))
  window.suxin.on('music-scan', (scan) => useMusic.setState({ scan }))
}

export function useMusicLibrary() {
  useEffect(initMusicStore, [])
  return useMusic()
}

export const coverUrl = (t?: Pick<Track, 'cover'> | null) => (t?.cover ? `suxin://cover/${t.cover}` : undefined)
export const audioUrl = (id: string) => `suxin://audio/${id}`

export interface Album {
  key: string
  name: string
  artist: string
  cover?: string
  tracks: Track[]
}

export function groupAlbums(tracks: Track[]): Album[] {
  const map = new Map<string, Album>()
  for (const t of tracks) {
    const key = `${t.album}|${t.artist}`
    let a = map.get(key)
    if (!a) map.set(key, (a = { key, name: t.album, artist: t.artist, cover: t.cover, tracks: [] }))
    if (!a.cover && t.cover) a.cover = t.cover
    a.tracks.push(t)
  }
  return [...map.values()].sort((a, b) => a.name.localeCompare(b.name, 'zh'))
}

export function groupBy(tracks: Track[], key: (t: Track) => string) {
  const map = new Map<string, Track[]>()
  for (const t of tracks) {
    const k = key(t)
    const list = map.get(k)
    if (list) list.push(t)
    else map.set(k, [t])
  }
  return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0], 'zh'))
}
