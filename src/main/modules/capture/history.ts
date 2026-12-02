import { app, nativeImage, type NativeImage } from 'electron'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { CaptureItem } from '@shared/ipc-types'
import { broadcast } from '../../windows/common'

const MAX_ITEMS = 500
const indexFile = () => join(app.getPath('userData'), 'captures.json')
export const thumbsDir = () => join(app.getPath('userData'), 'thumbs')

let items: CaptureItem[] | null = null

function load(): CaptureItem[] {
  if (items) return items
  try {
    items = existsSync(indexFile()) ? (JSON.parse(readFileSync(indexFile(), 'utf8')) as CaptureItem[]) : []
  } catch (err) {
    console.error('[capture] history index unreadable, starting empty', err)
    items = []
  }
  return items
}

function persist() {
  writeFileSync(indexFile(), JSON.stringify(load(), null, 1), 'utf8')
  broadcast('captures-changed', listCaptures())
}

/** History entries whose file still exists, newest first. */
export function listCaptures(): CaptureItem[] {
  return load()
    .filter((i) => existsSync(i.path))
    .map((i) => (i.kind ? i : { ...i, kind: 'image' as const }))
}

export function getCapture(id: string): CaptureItem | undefined {
  return load().find((i) => i.id === id)
}

export function thumbPath(id: string) {
  return join(thumbsDir(), `${id}.jpg`)
}

export function addCapture(path: string, image: NativeImage, pinned: boolean): CaptureItem {
  const { width, height } = image.getSize()
  const item: CaptureItem = {
    id: randomUUID(),
    kind: 'image',
    name: path.split(/[\\/]/).pop()!,
    path,
    width,
    height,
    size: statSync(path).size,
    createdAt: Date.now(),
    pinned
  }
  const thumb = width > 480 ? image.resize({ width: 480, quality: 'good' }) : image
  return insert(item, thumb.toJPEG(82))
}

/** Records a finished screen recording. `thumb` is a JPEG made by the recorder window. */
export function addVideo(path: string, info: { width: number; height: number; durationMs: number }, thumb: Buffer | null): CaptureItem {
  const item: CaptureItem = {
    id: randomUUID(),
    kind: 'video',
    name: path.split(/[\\/]/).pop()!,
    path,
    width: info.width,
    height: info.height,
    size: statSync(path).size,
    createdAt: Date.now(),
    pinned: false,
    duration: Math.round(info.durationMs / 1000)
  }
  return insert(item, thumb)
}

function insert(item: CaptureItem, thumb: Buffer | null) {
  if (thumb?.length) {
    mkdirSync(thumbsDir(), { recursive: true })
    writeFileSync(thumbPath(item.id), thumb)
  }
  const list = load()
  list.unshift(item)
  for (const old of list.splice(MAX_ITEMS)) rmSync(thumbPath(old.id), { force: true })
  persist()
  return item
}

export function markPinned(id: string) {
  const item = getCapture(id)
  if (item && !item.pinned) {
    item.pinned = true
    persist()
  }
}

/** Drops the entry and its thumbnail. The file itself is trashed by the caller. */
export function removeCapture(id: string) {
  items = load().filter((i) => i.id !== id)
  rmSync(thumbPath(id), { force: true })
  persist()
}

export function imageForCapture(id: string): NativeImage | null {
  const item = getCapture(id)
  if (!item || !existsSync(item.path)) return null
  const img = nativeImage.createFromPath(item.path)
  return img.isEmpty() ? null : img
}
