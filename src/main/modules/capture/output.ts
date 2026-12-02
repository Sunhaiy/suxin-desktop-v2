import { dialog, nativeImage, shell, type NativeImage } from 'electron'
import { copyImage } from './clipboard'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { extname, join } from 'node:path'
import type { CaptureAction, Rect } from '@shared/ipc-types'
import { getSettings } from '../../store'
import { addCapture, getCapture, imageForCapture, markPinned, removeCapture } from './history'
import { openPin } from './pin'

function stamp(d = new Date()) {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`
}

function encode(image: NativeImage, path: string) {
  return /\.jpe?g$/i.test(extname(path)) ? image.toJPEG(92) : image.toPNG()
}

function uniquePath(dir: string, base: string, ext: string) {
  let path = join(dir, `${base}.${ext}`)
  for (let i = 2; existsSync(path); i++) path = join(dir, `${base}_${i}.${ext}`)
  return path
}

/** Writes into the capture folder and records it in the history. */
function saveToHistory(image: NativeImage, pinned: boolean) {
  const { captureDir, captureFormat } = getSettings()
  mkdirSync(captureDir, { recursive: true })
  const path = uniquePath(captureDir, `素心截图_${stamp()}`, captureFormat)
  writeFileSync(path, encode(image, path))
  return addCapture(path, image, pinned)
}

/** Asks for a path and writes the image there. Returns the chosen path, or null if cancelled. */
export async function saveAsDialog(image: NativeImage): Promise<string | null> {
  const { captureDir, captureFormat } = getSettings()
  const { canceled, filePath } = await dialog.showSaveDialog({
    title: '保存截图',
    defaultPath: join(captureDir, `素心截图_${stamp()}.${captureFormat}`),
    filters: [
      { name: 'PNG 图片', extensions: ['png'] },
      { name: 'JPG 图片', extensions: ['jpg', 'jpeg'] }
    ]
  })
  if (canceled || !filePath) return null
  writeFileSync(filePath, encode(image, filePath))
  return filePath
}

/**
 * Handles a finished selection from the overlay.
 * - copy: clipboard
 * - save: Save As dialog (that file becomes the history entry)
 * - pin:  floating window at the original screen position
 * With autoSave on, copy/pin (and a cancelled save) also keep a file in the capture folder.
 */
export async function deliverCapture(action: CaptureAction, png: Buffer, screenRect: Rect) {
  const image = nativeImage.createFromBuffer(png)
  if (image.isEmpty()) return
  const { autoSave } = getSettings()

  if (action === 'copy') {
    await copyImage(image)
    if (autoSave) saveToHistory(image, false)
  } else if (action === 'pin') {
    openPin(image, screenRect)
    if (autoSave) saveToHistory(image, true)
  } else {
    const path = await saveAsDialog(image)
    if (path) addCapture(path, image, false)
    else if (autoSave) saveToHistory(image, false)
  }
}

export async function captureItemAction(id: string, action: string) {
  const item = getCapture(id)
  if (!item) return
  if (action === 'reveal') return shell.showItemInFolder(item.path)
  if (action === 'open') {
    await shell.openPath(item.path)
    return
  }
  if (action === 'delete') {
    // Recycle bin, so a mistaken delete can be undone from Explorer.
    if (existsSync(item.path)) await shell.trashItem(item.path)
    return removeCapture(id)
  }
  const image = imageForCapture(id)
  if (!image) return
  if (action === 'copy') await copyImage(image)
  if (action === 'pin') {
    openPin(image)
    markPinned(id)
  }
}
