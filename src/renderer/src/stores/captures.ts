import { useEffect } from 'react'
import { create } from 'zustand'
import type { CaptureItem } from '@shared/ipc-types'

interface CapturesState {
  items: CaptureItem[]
  loaded: boolean
}

export const useCaptures = create<CapturesState>(() => ({ items: [], loaded: false }))

let subscribed = false

/** Loads capture history once and keeps it in sync with main's `captures-changed` events. */
export function useCaptureHistory() {
  useEffect(() => {
    if (subscribed) return
    subscribed = true
    window.suxin.listCaptures().then((items) => useCaptures.setState({ items, loaded: true }))
    window.suxin.on('captures-changed', (items) => useCaptures.setState({ items, loaded: true }))
  }, [])
  return useCaptures()
}

export const thumbUrl = (id: string) => `suxin://thumb/${id}`

export function formatBytes(n: number) {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`
  return `${(n / 1024 / 1024).toFixed(1)} MB`
}

export function formatWhen(ts: number) {
  const d = new Date(ts)
  const now = new Date()
  const hm = `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`
  if (d.toDateString() === now.toDateString()) return `今天 ${hm}`
  const y = new Date(now)
  y.setDate(now.getDate() - 1)
  if (d.toDateString() === y.toDateString()) return `昨天 ${hm}`
  return `${d.getMonth() + 1}月${d.getDate()}日 ${hm}`
}

export const isToday = (ts: number) => new Date(ts).toDateString() === new Date().toDateString()
