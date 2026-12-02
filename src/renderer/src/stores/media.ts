import { useEffect } from 'react'
import { create } from 'zustand'
import type { RecordStatus, WallpaperState } from '@shared/ipc-types'

/* ---------- wallpapers ---------- */

export const useWallpapers = create<WallpaperState & { loaded: boolean }>(() => ({
  items: [],
  assign: {},
  paused: false,
  autoPaused: null,
  pauseOnFullscreen: true,
  pauseOnBattery: true,
  supported: true,
  loaded: false
}))

let wpStarted = false
export function useWallpaperState() {
  useEffect(() => {
    if (wpStarted) return
    wpStarted = true
    window.suxin.getWallpapers().then((s) => useWallpapers.setState({ ...s, loaded: true }))
    window.suxin.on('wallpapers-changed', (s) => useWallpapers.setState({ ...s, loaded: true }))
  }, [])
  return useWallpapers()
}

export const wpUrl = (id: string, rest = '') => `suxin://wp/${id}/${rest}`

/* ---------- recording status ---------- */

export const useRecordStatus = create<RecordStatus>(() => ({ phase: 'idle' }))
let recStarted = false
export function useRecording() {
  useEffect(() => {
    if (recStarted) return
    recStarted = true
    window.suxin.getRecordStatus().then((s) => useRecordStatus.setState(s, true))
    window.suxin.on('record-status', (s) => useRecordStatus.setState(s, true))
  }, [])
  return useRecordStatus()
}

/* ---------- formatting ---------- */

export function formatTime(sec: number) {
  const s = Math.max(0, Math.floor(sec || 0))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const r = String(s % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${r}` : `${m}:${r}`
}
