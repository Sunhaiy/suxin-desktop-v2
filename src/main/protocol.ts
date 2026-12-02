import { protocol } from 'electron'
import { createReadStream, existsSync, statSync } from 'node:fs'
import { extname, join } from 'node:path'
import { Readable } from 'node:stream'
import { getCapture, thumbPath } from './modules/capture/history'
import { coversDir, getTrack } from './modules/music/library'
import { resolveWallpaperFile } from './modules/wallpaper/manager'

const SCHEME = 'suxin'

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.bmp': 'image/bmp',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.webm': 'video/webm',
  '.mkv': 'video/x-matroska',
  '.mov': 'video/quicktime',
  '.mp3': 'audio/mpeg',
  '.flac': 'audio/flac',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.ogg': 'audio/ogg',
  '.oga': 'audio/ogg',
  '.opus': 'audio/ogg',
  '.wav': 'audio/wav',
  '.wma': 'audio/x-ms-wma'
}

/** Must run before app ready. */
export function registerSchemes() {
  protocol.registerSchemesAsPrivileged([
    { scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: false } }
  ])
}

const notFound = () => new Response('not found', { status: 404 })

/** Serves a file with HTTP Range support, which <audio>/<video> need for seeking. */
function serveFile(path: string, req: Request): Response {
  if (!existsSync(path)) return notFound()
  const size = statSync(path).size
  const type = MIME[extname(path).toLowerCase()] ?? 'application/octet-stream'
  const range = req.headers.get('range')
  const m = range && /bytes=(\d*)-(\d*)/.exec(range)
  if (m && size > 0) {
    let start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]))
    let end = m[1] && m[2] ? Number(m[2]) : size - 1
    end = Math.min(end, size - 1)
    if (start > end) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } })
    start = Math.max(0, start)
    const body = Readable.toWeb(createReadStream(path, { start, end })) as ReadableStream
    return new Response(body, {
      status: 206,
      headers: { 'Content-Type': type, 'Content-Length': String(end - start + 1), 'Content-Range': `bytes ${start}-${end}/${size}`, 'Accept-Ranges': 'bytes' }
    })
  }
  const body = Readable.toWeb(createReadStream(path)) as ReadableStream
  return new Response(body, { headers: { 'Content-Type': type, 'Content-Length': String(size), 'Accept-Ranges': 'bytes' } })
}

const ID = /^[0-9a-z-]{8,64}$/i

/**
 * suxin://thumb/<captureId>      capture/recording thumbnail
 * suxin://capture/<captureId>    original capture or recording
 * suxin://audio/<trackId>        music file
 * suxin://cover/<coverId>        album cover
 * suxin://wp/<wallpaperId>/<…>   wallpaper media / web wallpaper files
 * Only ids known to the app resolve, so arbitrary paths can't be read.
 */
export function registerProtocol() {
  protocol.handle(SCHEME, async (req) => {
    const url = new URL(req.url)
    const [id = '', ...restParts] = url.pathname.replace(/^\//, '').split('/')
    const key = decodeURIComponent(id)
    if (!ID.test(key)) return new Response('bad id', { status: 400 })
    const rest = restParts.map(decodeURIComponent).join('/')

    switch (url.host) {
      case 'thumb': {
        return getCapture(key) ? serveFile(thumbPath(key), req) : notFound()
      }
      case 'capture': {
        const item = getCapture(key)
        return item ? serveFile(item.path, req) : notFound()
      }
      case 'audio': {
        const t = getTrack(key)
        return t ? serveFile(t.path, req) : notFound()
      }
      case 'cover': {
        return /^[0-9a-f]{16}$/.test(key) ? serveFile(join(coversDir(), `${key}.jpg`), req) : notFound()
      }
      case 'wp': {
        const path = resolveWallpaperFile(key, rest)
        return path ? serveFile(path, req) : notFound()
      }
    }
    return notFound()
  })
}
