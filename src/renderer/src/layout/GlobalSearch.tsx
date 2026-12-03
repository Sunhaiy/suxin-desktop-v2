import { AutoComplete, Input, type InputRef } from 'antd'
import { Image01Icon, MusicNote03Icon, Search01Icon, Video01Icon, WallpaperIcon } from '@hugeicons/core-free-icons'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router'
import { Icon } from '@/components/Icon'
import { thumbUrl, useCaptures } from '@/stores/captures'
import { useWallpapers } from '@/stores/media'
import { coverUrl, useMusic } from '@/stores/music'
import { usePlayer } from '@/stores/player'

const PAGES: [string, string][] = [
  ['首页', '/'],
  ['截图录屏', '/capture'],
  ['个性化', '/wallpaper'],
  ['本地音乐', '/music'],
  ['邮件', '/mail'],
  ['Cloud', '/cloud'],
  ['设置', '/settings']
]

function Hit({ thumb, icon, title, sub }: { thumb?: string; icon: ReactNode; title: string; sub?: string }) {
  return (
    <div className="row" style={{ gap: 10 }}>
      {thumb ? (
        <img src={thumb} alt="" style={{ width: 28, height: 28, borderRadius: 'var(--ant-border-radius-sm)', objectFit: 'cover' }} />
      ) : (
        <span style={{ width: 28, display: 'grid', placeItems: 'center', color: 'var(--ant-color-text-tertiary)' }}>{icon}</span>
      )}
      <div className="grow">
        <div className="ellipsis">{title}</div>
        {sub && <div className="ellipsis muted" style={{ fontSize: 'var(--ant-font-size-sm)' }}>{sub}</div>}
      </div>
    </div>
  )
}

/** One search over pages, music, captures and wallpapers (Ctrl+K). */
export function GlobalSearch() {
  const navigate = useNavigate()
  const [q, setQ] = useState('')
  const inputRef = useRef<InputRef>(null)
  const tracks = useMusic((s) => s.tracks)
  const captures = useCaptures((s) => s.items)
  const wallpapers = useWallpapers((s) => s.items)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        inputRef.current?.focus()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const { options, actions } = useMemo(() => {
    const k = q.trim().toLowerCase()
    const actions = new Map<string, () => void>()
    if (!k) return { options: [], actions }
    const group = (label: string, items: { key: string; node: ReactNode; run(): void }[]) => {
      items.forEach((i) => actions.set(i.key, i.run))
      return items.length ? [{ label, options: items.map((i) => ({ value: i.key, label: i.node })) }] : []
    }
    const ids = tracks.map((t) => t.id)
    const options = [
      ...group('页面', PAGES.filter(([t]) => t.includes(k)).map(([t, p]) => ({ key: 'p' + p, node: <Hit icon={null} title={t} />, run: () => navigate(p) }))),
      ...group(
        '音乐',
        tracks
          .filter((t) => `${t.title} ${t.artist} ${t.album}`.toLowerCase().includes(k))
          .slice(0, 6)
          .map((t) => ({
            key: 't' + t.id,
            node: <Hit thumb={coverUrl(t)} icon={<Icon icon={MusicNote03Icon} />} title={t.title} sub={t.artist} />,
            run: () => usePlayer.getState().playQueue(ids, ids.indexOf(t.id))
          }))
      ),
      ...group(
        '截图录屏',
        captures
          .filter((c) => c.name.toLowerCase().includes(k))
          .slice(0, 5)
          .map((c) => ({
            key: 'c' + c.id,
            node: <Hit thumb={thumbUrl(c.id)} icon={<Icon icon={c.kind === 'video' ? Video01Icon : Image01Icon} />} title={c.name} />,
            run: () => window.suxin.captureItemAction(c.id, 'open')
          }))
      ),
      ...group(
        '壁纸',
        wallpapers
          .filter((w) => w.name.toLowerCase().includes(k))
          .slice(0, 5)
          .map((w) => ({ key: 'w' + w.id, node: <Hit icon={<Icon icon={WallpaperIcon} />} title={w.name} />, run: () => navigate(`/wallpaper?select=${w.id}`) }))
      )
    ]
    return { options, actions }
  }, [q, tracks, captures, wallpapers, navigate])

  return (
    <AutoComplete
      style={{ width: '100%' }}
      value={q}
      options={options}
      onSearch={setQ}
      onSelect={(key: string) => {
        actions.get(key)?.()
        setQ('')
        inputRef.current?.blur()
      }}
      notFoundContent={q.trim() ? '没有找到结果' : null}
      popupMatchSelectWidth={300}
    >
      <Input ref={inputRef} variant="filled" placeholder="搜索" prefix={<Icon icon={Search01Icon} className="muted" />} suffix={<span className="muted" style={{ fontSize: 'var(--ant-font-size-sm)' }}>Ctrl K</span>} allowClear={false} />
    </AutoComplete>
  )
}
