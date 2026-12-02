import { useEffect, useRef, useState, type CSSProperties } from 'react'
import type { WallpaperConfig, WallpaperFit } from '@shared/ipc-types'

const fit: Record<WallpaperFit, CSSProperties['objectFit']> = { cover: 'cover', contain: 'contain', fill: 'fill', center: 'none' }
const url = (id: string, rest = '') => `suxin://wp/${id}/${rest}`
const layer: CSSProperties = { position: 'fixed', inset: 0, width: '100%', height: '100%' }

function Video({ cfg }: { cfg: WallpaperConfig }) {
  const ref = useRef<HTMLVideoElement>(null)
  const item = cfg.item!
  useEffect(() => {
    const v = ref.current
    if (!v) return
    v.playbackRate = item.props.speed
    v.volume = item.props.volume / 100
    v.muted = item.props.muted
    if (cfg.paused) v.pause()
    else v.play().catch(() => {})
  }, [cfg, item])
  return <video ref={ref} src={url(item.id)} style={{ ...layer, objectFit: fit[item.props.fit] }} loop autoPlay muted={item.props.muted} playsInline />
}

/** Cross-fading slideshow. Two stacked <img>s swap opacity on each tick. */
function Slideshow({ cfg }: { cfg: WallpaperConfig }) {
  const item = cfg.item!
  const count = item.images?.length ?? 0
  const [index, setIndex] = useState(0)
  const [front, setFront] = useState(0)
  const [srcs, setSrcs] = useState<[string, string]>([url(item.id, '0'), url(item.id, '0')])
  useEffect(() => {
    setIndex(0)
    setSrcs([url(item.id, '0'), url(item.id, '0')])
  }, [item.id])
  useEffect(() => {
    if (cfg.paused || count < 2) return
    const t = setInterval(() => {
      setIndex((i) => {
        const n = (i + 1) % count
        setFront((f) => {
          const back = 1 - f
          setSrcs((s) => {
            const next = [...s] as [string, string]
            next[back] = url(item.id, String(n))
            return next
          })
          return back
        })
        return n
      })
    }, item.props.interval * 60_000)
    return () => clearInterval(t)
  }, [cfg.paused, count, item.id, item.props.interval])
  void index
  return (
    <>
      {srcs.map((src, i) => (
        <img key={i} src={src} alt="" style={{ ...layer, objectFit: fit[item.props.fit], opacity: i === front ? 1 : 0, transition: 'opacity 1.2s ease' }} />
      ))}
    </>
  )
}

export function WallpaperHost() {
  const [cfg, setCfg] = useState<WallpaperConfig | null>(null)
  useEffect(() => {
    window.suxin.getWallpaperConfig().then(setCfg)
    return window.suxin.on('wallpaper-config', setCfg)
  }, [])
  if (!cfg?.item) return null
  return cfg.item.type === 'video' ? <Video cfg={cfg} /> : <Slideshow cfg={cfg} />
}
