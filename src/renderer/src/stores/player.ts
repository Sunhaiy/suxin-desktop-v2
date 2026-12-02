import { useEffect } from 'react'
import { create } from 'zustand'
import type { Track } from '@shared/ipc-types'
import { audioUrl, coverUrl, initMusicStore, useMusic } from './music'

export type RepeatMode = 'off' | 'all' | 'one'

interface PlayerState {
  queue: string[]
  index: number
  playing: boolean
  position: number
  duration: number
  volume: number
  muted: boolean
  shuffle: boolean
  repeat: RepeatMode
  error: string | null
  playQueue(ids: string[], start?: number): void
  playNext(ids: string[]): void
  toggle(): void
  next(auto?: boolean): void
  prev(): void
  seek(sec: number): void
  setVolume(v: number): void
  toggleMute(): void
  toggleShuffle(): void
  cycleRepeat(): void
}

const STORAGE = 'suxin-player'
const audio = typeof Audio !== 'undefined' ? new Audio() : (null as unknown as HTMLAudioElement)
let history: number[] = []
let loadedId: string | null = null

const saved = (() => {
  try {
    return JSON.parse(localStorage.getItem(STORAGE) ?? '{}') as Partial<PlayerState>
  } catch {
    return {}
  }
})()

export const usePlayer = create<PlayerState>((set, get) => ({
  queue: saved.queue ?? [],
  index: saved.index ?? 0,
  playing: false,
  position: saved.position ?? 0,
  duration: 0,
  volume: saved.volume ?? 70,
  muted: saved.muted ?? false,
  shuffle: saved.shuffle ?? false,
  repeat: saved.repeat ?? 'all',
  error: null,

  playQueue(ids, start = 0) {
    if (!ids.length) return
    history = []
    set({ queue: ids, index: Math.min(Math.max(start, 0), ids.length - 1), position: 0, error: null })
    load(true)
  },
  playNext(ids) {
    const { queue, index } = get()
    if (!queue.length) return get().playQueue(ids)
    const rest = queue.filter((id, i) => i <= index || !ids.includes(id))
    rest.splice(index + 1, 0, ...ids.filter((id) => id !== queue[index]))
    set({ queue: rest })
  },
  toggle() {
    if (!get().queue.length) return
    if (audio.paused) {
      if (loadedId !== get().queue[get().index]) load(true, get().position)
      else audio.play().catch(() => {})
    } else audio.pause()
  },
  next(auto = false) {
    const { queue, index, shuffle, repeat } = get()
    if (!queue.length) return
    if (auto && repeat === 'one') {
      audio.currentTime = 0
      audio.play().catch(() => {})
      return
    }
    let n: number
    if (shuffle && queue.length > 1) {
      do n = Math.floor(Math.random() * queue.length)
      while (n === index)
    } else n = index + 1
    if (n >= queue.length) {
      if (auto && repeat === 'off') {
        set({ playing: false, position: 0 })
        audio.currentTime = 0
        return
      }
      n = 0
    }
    history.push(index)
    set({ index: n, position: 0 })
    load(true)
  },
  prev() {
    const { index, queue } = get()
    if (!queue.length) return
    if (audio.currentTime > 3) {
      audio.currentTime = 0
      return
    }
    const back = history.pop()
    set({ index: back ?? (index - 1 + queue.length) % queue.length, position: 0 })
    load(true)
  },
  seek(sec) {
    if (loadedId) audio.currentTime = sec
    set({ position: sec })
  },
  setVolume(volume) {
    set({ volume, muted: false })
  },
  toggleMute() {
    set({ muted: !get().muted })
  },
  toggleShuffle() {
    set({ shuffle: !get().shuffle })
  },
  cycleRepeat() {
    set({ repeat: ({ off: 'all', all: 'one', one: 'off' } as const)[get().repeat] })
  }
}))

export function currentTrack(): Track | undefined {
  const { queue, index } = usePlayer.getState()
  return useMusic.getState().byId.get(queue[index])
}

export function useCurrentTrack(): Track | undefined {
  const id = usePlayer((s) => s.queue[s.index])
  return useMusic((s) => (id ? s.byId.get(id) : undefined))
}

function load(play: boolean, at = 0) {
  const { queue, index } = usePlayer.getState()
  const id = queue[index]
  if (!id) return
  loadedId = id
  audio.src = audioUrl(id)
  audio.currentTime = at
  if (play) audio.play().catch(() => {})
  updateSession()
}

function updateSession() {
  const t = currentTrack()
  if (!t || !('mediaSession' in navigator)) return
  const art = coverUrl(t)
  navigator.mediaSession.metadata = new MediaMetadata({
    title: t.title,
    artist: t.artist,
    album: t.album,
    artwork: art ? [{ src: art, sizes: '600x600', type: 'image/jpeg' }] : []
  })
}

let wired = false

/** Mount once in the main window: binds the <audio> element, media keys, tray commands and persistence. */
export function usePlayerEngine() {
  useEffect(() => {
    initMusicStore()
    if (wired) return
    wired = true
    const s = () => usePlayer.getState()
    const apply = () => {
      audio.volume = (s().volume / 100) ** 1.6 // perceptual curve
      audio.muted = s().muted
    }
    apply()
    usePlayer.subscribe(apply)

    audio.addEventListener('timeupdate', () => usePlayer.setState({ position: audio.currentTime }))
    audio.addEventListener('loadedmetadata', () => usePlayer.setState({ duration: audio.duration || currentTrack()?.duration || 0 }))
    audio.addEventListener('play', () => usePlayer.setState({ playing: true, error: null }))
    audio.addEventListener('pause', () => usePlayer.setState({ playing: false }))
    audio.addEventListener('ended', () => s().next(true))
    audio.addEventListener('error', () => {
      if (!loadedId) return
      usePlayer.setState({ error: '无法播放此文件，已跳过', playing: false })
      setTimeout(() => s().next(true), 800)
    })

    const ms = navigator.mediaSession
    if (ms) {
      ms.setActionHandler('play', () => s().toggle())
      ms.setActionHandler('pause', () => s().toggle())
      ms.setActionHandler('previoustrack', () => s().prev())
      ms.setActionHandler('nexttrack', () => s().next())
      ms.setActionHandler('seekto', (d) => d.seekTime != null && s().seek(d.seekTime))
    }

    // Library arrives after the saved queue: refresh metadata and drop ids that no longer exist.
    useMusic.subscribe((m, prev) => {
      if (m.byId === prev.byId) return
      const { queue, index } = s()
      const cur = queue[index]
      const valid = queue.filter((id) => m.byId.has(id))
      if (valid.length !== queue.length) usePlayer.setState({ queue: valid, index: Math.max(0, valid.indexOf(cur)) })
      updateSession()
      const t = currentTrack()
      if (t && !s().duration) usePlayer.setState({ duration: t.duration })
    })

    window.suxin.on('player-command', (cmd) => (cmd === 'playPause' ? s().toggle() : cmd === 'next' ? s().next() : s().prev()))

    const persist = () => {
      const { queue, index, position, volume, muted, shuffle, repeat } = s()
      localStorage.setItem(STORAGE, JSON.stringify({ queue, index, position, volume, muted, shuffle, repeat }))
    }
    setInterval(persist, 5000)
    window.addEventListener('beforeunload', persist)
  }, [])
}
