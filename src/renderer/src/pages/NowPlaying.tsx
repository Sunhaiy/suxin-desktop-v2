import { Button, Segmented } from 'antd'
import { ArrowLeft01Icon } from '@hugeicons/core-free-icons'
import { Icon } from '@/components/Icon'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { Cover, Empty } from '@/components/common'
import { LikeButton, PlayControls, ProgressBar } from '@/layout/PlayerBar'
import { formatTime } from '@/stores/media'
import { coverUrl, useMusic } from '@/stores/music'
import { useCurrentTrack, usePlayer } from '@/stores/player'

interface Line {
  t: number
  text: string
}

/** Parses LRC: multiple [mm:ss.xx] tags per line and an optional [offset:±ms]. */
function parseLrc(src: string): Line[] | null {
  let offset = 0
  const out: Line[] = []
  for (const raw of src.split(/\r?\n/)) {
    const off = /^\[offset:\s*([+-]?\d+)\]/i.exec(raw)
    if (off) {
      offset = Number(off[1]) / 1000
      continue
    }
    const tags = [...raw.matchAll(/\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g)]
    if (!tags.length) continue
    const text = raw.replace(/\[[^\]]*\]/g, '').trim()
    for (const m of tags) {
      const frac = m[3] ? Number(m[3]) / 10 ** m[3].length : 0
      out.push({ t: Number(m[1]) * 60 + Number(m[2]) + frac - offset, text })
    }
  }
  return out.length ? out.sort((a, b) => a.t - b.t) : null
}

export function NowPlayingPage() {
  const navigate = useNavigate()
  const track = useCurrentTrack()
  const position = usePlayer((s) => s.position)
  const { queue, index } = usePlayer()
  const byId = useMusic((s) => s.byId)
  const [raw, setRaw] = useState<string | null | undefined>(undefined)
  const [tab, setTab] = useState<'lyrics' | 'queue'>('lyrics')
  const activeRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    setRaw(undefined)
    if (track) window.suxin.getLyrics(track.id).then(setRaw)
  }, [track?.id])

  const lines = useMemo(() => (raw ? parseLrc(raw) : null), [raw])
  const plain = raw && !lines ? raw : null
  let active = -1
  if (lines) for (let i = 0; i < lines.length && lines[i].t <= position + 0.25; i++) active = i

  // Scroll only the list itself; scrollIntoView would also shift the page's overflow-hidden ancestors.
  useEffect(() => {
    const el = activeRef.current
    const box = el?.closest('.lyrics, .queue') as HTMLElement | null
    if (el && box) box.scrollTo({ top: el.offsetTop - box.clientHeight / 2 + el.offsetHeight / 2, behavior: 'smooth' })
  }, [active, tab])

  if (!track) {
    return (
      <div className="page full">
        <Empty title="还没有播放的歌曲">
          <Button type="primary" onClick={() => navigate('/music')}>打开本地音乐</Button>
        </Empty>
      </div>
    )
  }

  const cover = coverUrl(track)
  return (
    <div className="page full now-playing">
      <div className="np-backdrop" style={cover ? { backgroundImage: `url("${cover}")` } : undefined} />
      <div className="np-veil" />
      <Button type="text" shape="circle" icon={<Icon icon={ArrowLeft01Icon} />} className="np-back" onClick={() => navigate(-1)} aria-label="返回" />
      <div className="np-inner">
        <div className="np-left">
          <div className="np-cover">
            <Cover src={cover} size={300} text={track.title} />
          </div>
          <div className="row" style={{ width: 340, marginTop: 26 }}>
            <div className="grow">
              <div className="ellipsis" style={{ fontSize: 'var(--ant-font-size-heading-4)', fontWeight: 'var(--ant-font-weight-strong)' }}>{track.title}</div>
              <div className="muted ellipsis">{track.artist} · {track.album}</div>
            </div>
            <LikeButton id={track.id} />
          </div>
          <div style={{ width: 340, margin: '14px 0 8px' }}>
            <ProgressBar />
          </div>
          <PlayControls large />
        </div>

        <div className="np-right">
          <Segmented
            style={{ alignSelf: 'flex-start', marginBottom: 8 }}
            value={tab}
            onChange={(v) => setTab(v as typeof tab)}
            options={[{ value: 'lyrics', label: '歌词' }, { value: 'queue', label: `播放队列 ${queue.length}` }]}
          />
          {tab === 'lyrics' ? (
            <div className="lyrics">
              {raw === undefined ? null : lines ? (
                <div className="lyrics-track">
                  {lines.map((l, i) => (
                    <div
                      key={i}
                      ref={i === active ? activeRef : undefined}
                      className={`lyric${i === active ? ' active' : ''}`}
                      onClick={() => usePlayer.getState().seek(l.t)}
                    >
                      {l.text || '♪'}
                    </div>
                  ))}
                </div>
              ) : plain ? (
                <div className="lyrics-plain">{plain}</div>
              ) : (
                <div className="lyrics-none">
                  <div>暂无歌词</div>
                  <div className="muted" style={{ fontSize: 'var(--ant-font-size-sm)' }}>把同名 .lrc 文件放在歌曲旁边即可显示</div>
                </div>
              )}
            </div>
          ) : (
            <div className="queue">
              {queue.map((id, i) => {
                const t = byId.get(id)
                if (!t) return null
                return (
                  <div
                    key={id + i}
                    ref={i === index ? activeRef : undefined}
                    className={`queue-row${i === index ? ' current' : ''}`}
                    onDoubleClick={() => usePlayer.getState().playQueue(queue, i)}
                  >
                    <Cover src={coverUrl(t)} size={40} text={t.title} />
                    <div className="grow">
                      <div className="ellipsis">{t.title}</div>
                      <div className="muted ellipsis" style={{ fontSize: 'var(--ant-font-size-sm)' }}>{t.artist}</div>
                    </div>
                    <span className="muted">{formatTime(t.duration)}</span>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
