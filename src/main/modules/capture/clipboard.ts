import { clipboard, ClipboardItem, type NativeImage } from 'electron'

/** Electron 45 replaced clipboard.writeImage with the W3C-style async ClipboardItem API. */
export function copyImage(image: NativeImage) {
  const png = image.toPNG()
  return clipboard.write([new ClipboardItem({ 'image/png': new Blob([new Uint8Array(png)], { type: 'image/png' }) })])
}
