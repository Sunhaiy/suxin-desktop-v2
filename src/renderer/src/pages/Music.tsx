import { Button, Card, Dropdown, Flex, Input, List, Menu, Modal, Progress, Table, Tooltip, Typography, type MenuProps, type TableColumnsType } from 'antd'
import {
  Add01Icon,
  Album02Icon,
  ArrowLeft01Icon,
  Delete02Icon,
  FavouriteIcon,
  Folder01Icon,
  FolderAddIcon,
  FolderOpenIcon,
  LeftToRightListBulletIcon,
  MusicNote03Icon,
  PencilEdit02Icon,
  PlayIcon,
  Playlist01Icon,
  Refresh01Icon,
  Search01Icon,
  ShuffleIcon,
  UserIcon
} from '@hugeicons/core-free-icons'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Cover, Empty } from '@/components/common'
import { Icon } from '@/components/Icon'
import { LikeButton } from '@/layout/PlayerBar'
import { formatTime } from '@/stores/media'
import { coverUrl, groupAlbums, groupBy, useMusic } from '@/stores/music'
import { useCurrentTrack, usePlayer } from '@/stores/player'
import type { Track } from '@shared/ipc-types'

type View =
  | { kind: 'all' }
  | { kind: 'liked' }
  | { kind: 'albums' }
  | { kind: 'album'; key: string }
  | { kind: 'artists' }
  | { kind: 'artist'; name: string }
  | { kind: 'folders' }
  | { kind: 'folder'; path: string }
  | { kind: 'playlist'; id: string }

const viewKey = (v: View) => (v.kind === 'album' ? 'albums' : v.kind === 'artist' ? 'artists' : v.kind === 'folder' ? 'folders' : v.kind === 'playlist' ? 'pl:' + v.id : v.kind)

/** Height of an element, kept up to date (Table's virtual scroll needs a number). */
function useHeight<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  const [h, setH] = useState(400)
  useEffect(() => {
    if (!ref.current) return
    const ro = new ResizeObserver(([e]) => setH(Math.floor(e.contentRect.height)))
    ro.observe(ref.current)
    return () => ro.disconnect()
  }, [])
  return [ref, h] as const
}

function TrackTable({ tracks, showAlbum, onContext }: { tracks: Track[]; showAlbum: boolean; onContext(e: React.MouseEvent, t: Track): void }) {
  const current = useCurrentTrack()
  const playing = usePlayer((s) => s.playing)
  const [ref, height] = useHeight<HTMLDivElement>()
  const ids = useMemo(() => tracks.map((t) => t.id), [tracks])
  const play = (i: number) => usePlayer.getState().playQueue(ids, i)

  const columns: TableColumnsType<Track> = [
    {
      key: 'n',
      width: 56,
      render: (_, t, i) =>
        current?.id === t.id ? (
          <span className={`eq${playing ? '' : ' paused'}`}><i /><i /><i /></span>
        ) : (
          <span className="muted" style={{ fontVariantNumeric: 'tabular-nums' }}>{i + 1}</span>
        )
    },
    {
      title: '标题',
      key: 'title',
      ellipsis: true,
      render: (_, t) => (
        <div className="row" style={{ gap: 12 }}>
          <Cover src={coverUrl(t)} size={36} text={t.title} />
          <span className="ellipsis" style={current?.id === t.id ? { color: 'var(--ant-color-primary)' } : undefined}>{t.title}</span>
        </div>
      )
    },
    { title: '歌手', dataIndex: 'artist', ellipsis: true, width: 180 },
    ...(showAlbum ? [{ title: '专辑', dataIndex: 'album', ellipsis: true, width: 200 } as const] : []),
    { key: 'like', width: 52, render: (_, t) => <LikeButton id={t.id} size="small" /> },
    { title: '时长', key: 'd', width: 72, align: 'right', render: (_, t) => <span className="muted">{formatTime(t.duration)}</span> }
  ]

  return (
    <div ref={ref} className="track-table">
      <Table<Track>
        rowKey="id"
        size="middle"
        virtual
        scroll={{ y: Math.max(200, height - 48) }}
        pagination={false}
        columns={columns}
        dataSource={tracks}
        onRow={(t, i) => ({ onDoubleClick: () => play(i ?? 0), onContextMenu: (e) => onContext(e, t) })}
      />
    </div>
  )
}

export function MusicPage() {
  const lib = useMusic()
  const [view, setView] = useState<View>({ kind: 'all' })
  const [query, setQuery] = useState('')
  const [ctx, setCtx] = useState<{ x: number; y: number; track: Track } | null>(null)
  const [plDialog, setPlDialog] = useState<{ mode: 'create' | 'rename'; id?: string; ids?: string[]; name: string } | null>(null)

  const albums = useMemo(() => groupAlbums(lib.tracks), [lib.tracks])
  const artists = useMemo(() => groupBy(lib.tracks, (t) => t.artist), [lib.tracks])
  const playlist = view.kind === 'playlist' ? lib.playlists.find((p) => p.id === view.id) : undefined
  const album = view.kind === 'album' ? albums.find((a) => a.key === view.key) : undefined

  const base: Track[] = useMemo(() => {
    switch (view.kind) {
      case 'liked':
        return lib.liked.map((id) => lib.byId.get(id)).filter(Boolean) as Track[]
      case 'album':
        return [...(album?.tracks ?? [])].sort((a, b) => (a.trackNo ?? 0) - (b.trackNo ?? 0))
      case 'artist':
        return lib.tracks.filter((t) => t.artist === view.name)
      case 'folder':
        return lib.tracks.filter((t) => t.folder === view.path)
      case 'playlist':
        return (playlist?.trackIds.map((id) => lib.byId.get(id)).filter(Boolean) as Track[]) ?? []
      default:
        return lib.tracks
    }
  }, [view, lib.tracks, lib.liked, lib.byId, album, playlist])

  const shown = useMemo(() => {
    const k = query.trim().toLowerCase()
    return k ? base.filter((t) => `${t.title} ${t.artist} ${t.album}`.toLowerCase().includes(k)) : base
  }, [base, query])

  useEffect(() => setQuery(''), [view])

  const ids = shown.map((t) => t.id)
  const playAll = (shuffle: boolean) => {
    if (!ids.length) return
    const p = usePlayer.getState()
    if (shuffle !== p.shuffle) p.toggleShuffle()
    p.playQueue(ids, shuffle ? Math.floor(Math.random() * ids.length) : 0)
  }

  const submitPlaylist = async () => {
    if (!plDialog?.name.trim()) return
    if (plDialog.mode === 'create') {
      const id = await window.suxin.createPlaylist(plDialog.name.trim(), plDialog.ids)
      if (!plDialog.ids) setView({ kind: 'playlist', id })
    } else if (plDialog.id) await window.suxin.renamePlaylist(plDialog.id, plDialog.name.trim())
    setPlDialog(null)
  }

  if (lib.loaded && lib.folders.length === 0) {
    return (
      <div className="page full" style={{ display: 'grid', placeItems: 'center' }}>
        <Empty title="还没有音乐" desc="选择存放歌曲的文件夹，支持 MP3、FLAC、M4A、OGG、WAV">
          <Button type="primary" icon={<Icon icon={FolderAddIcon} />} onClick={() => window.suxin.addMusicFolder()}>添加音乐文件夹</Button>
        </Empty>
      </div>
    )
  }

  const navItems: MenuProps['items'] = [
    { key: 'all', icon: <Icon icon={MusicNote03Icon} />, label: '全部歌曲' },
    { key: 'albums', icon: <Icon icon={Album02Icon} />, label: '专辑' },
    { key: 'artists', icon: <Icon icon={UserIcon} />, label: '歌手' },
    { key: 'folders', icon: <Icon icon={Folder01Icon} />, label: '文件夹' },
    {
      type: 'group',
      label: '歌单',
      children: [
        { key: 'liked', icon: <Icon icon={FavouriteIcon} />, label: '我喜欢' },
        ...lib.playlists.map((p) => ({ key: 'pl:' + p.id, icon: <Icon icon={Playlist01Icon} />, label: p.name })),
        { key: 'new', icon: <Icon icon={Add01Icon} />, label: '新建歌单' }
      ]
    }
  ]
  const onNav: MenuProps['onClick'] = ({ key }) => {
    if (key === 'new') return setPlDialog({ mode: 'create', name: '' })
    if (key.startsWith('pl:')) return setView({ kind: 'playlist', id: key.slice(3) })
    setView({ kind: key } as View)
  }

  const title =
    { all: '全部歌曲', liked: '我喜欢', albums: '专辑', artists: '歌手', folders: '文件夹' }[view.kind as string] ??
    (view.kind === 'album' ? album?.name : view.kind === 'artist' ? view.name : view.kind === 'folder' ? view.path.split(/[\\/]/).pop() : playlist?.name)
  const back: View | null = view.kind === 'album' ? { kind: 'albums' } : view.kind === 'artist' ? { kind: 'artists' } : view.kind === 'folder' ? { kind: 'folders' } : null
  const showsTracks = !['albums', 'artists', 'folders'].includes(view.kind)

  const ctxItems: MenuProps['items'] = ctx
    ? [
        { key: 'play', icon: <Icon icon={PlayIcon} />, label: '播放' },
        { key: 'next', icon: <Icon icon={LeftToRightListBulletIcon} />, label: '下一首播放' },
        {
          key: 'add',
          icon: <Icon icon={Playlist01Icon} />,
          label: '添加到歌单',
          children: [{ key: 'add:new', label: '新建歌单…' }, ...lib.playlists.map((p) => ({ key: 'add:' + p.id, label: p.name }))]
        },
        ...(view.kind === 'playlist' ? [{ key: 'remove', icon: <Icon icon={Delete02Icon} />, label: '从歌单移除' }] : []),
        { type: 'divider' as const },
        { key: 'reveal', icon: <Icon icon={FolderOpenIcon} />, label: '在文件夹中显示' }
      ]
    : []
  const onCtx: MenuProps['onClick'] = ({ key }) => {
    if (!ctx) return
    const id = ctx.track.id
    if (key === 'play') usePlayer.getState().playQueue(ids, ids.indexOf(id))
    else if (key === 'next') usePlayer.getState().playNext([id])
    else if (key === 'add:new') setPlDialog({ mode: 'create', ids: [id], name: '' })
    else if (key.startsWith('add:')) window.suxin.addToPlaylist(key.slice(4), [id])
    else if (key === 'remove' && view.kind === 'playlist') window.suxin.removeFromPlaylist(view.id, [id])
    else if (key === 'reveal') window.suxin.revealTrack(id)
    setCtx(null)
  }

  return (
    <div className="page full">
      <div className="music">
        <aside className="music-side">
          <Menu mode="inline" selectedKeys={[viewKey(view)]} items={navItems} onClick={onNav} />
        </aside>

        <section className="music-main">
          {lib.scan.scanning && <Progress percent={lib.scan.total ? Math.round((lib.scan.done / lib.scan.total) * 100) : 0} size="small" status="active" style={{ marginBottom: 12 }} />}

          <div className="music-head">
            {album && <Cover src={coverUrl(album)} size={112} text={album.name} />}
            <div className="grow">
              {back && <Button type="link" size="small" icon={<Icon icon={ArrowLeft01Icon} />} onClick={() => setView(back)} style={{ padding: 0 }}>返回</Button>}
              <Typography.Title level={3} style={{ margin: 0 }}>{title}</Typography.Title>
              <Typography.Text type="secondary">
                {album ? `${album.artist} · ` : ''}
                {showsTracks ? `${base.length} 首` : view.kind === 'albums' ? `${albums.length} 张专辑` : view.kind === 'artists' ? `${artists.length} 位歌手` : `${lib.folders.length} 个文件夹`}
              </Typography.Text>
            </div>
            {showsTracks && (
              <Flex gap={8}>
                <Button type="primary" icon={<Icon icon={PlayIcon} />} onClick={() => playAll(false)} disabled={!ids.length}>播放全部</Button>
                <Tooltip title="随机播放"><Button icon={<Icon icon={ShuffleIcon} />} onClick={() => playAll(true)} disabled={!ids.length} /></Tooltip>
                {playlist && (
                  <>
                    <Tooltip title="重命名"><Button icon={<Icon icon={PencilEdit02Icon} />} onClick={() => setPlDialog({ mode: 'rename', id: playlist.id, name: playlist.name })} /></Tooltip>
                    <Tooltip title="删除歌单"><Button danger icon={<Icon icon={Delete02Icon} />} onClick={() => window.suxin.deletePlaylist(playlist.id).then(() => setView({ kind: 'all' }))} /></Tooltip>
                  </>
                )}
                <Input style={{ width: 180 }} placeholder="搜索" value={query} onChange={(e) => setQuery(e.target.value)} prefix={<Icon icon={Search01Icon} className="muted" />} allowClear />
              </Flex>
            )}
            {view.kind === 'folders' && (
              <Flex gap={8}>
                <Button type="primary" icon={<Icon icon={FolderAddIcon} />} onClick={() => window.suxin.addMusicFolder()}>添加文件夹</Button>
                <Button icon={<Icon icon={Refresh01Icon} />} onClick={() => window.suxin.rescanMusic()} loading={lib.scan.scanning}>重新扫描</Button>
              </Flex>
            )}
          </div>

          {showsTracks &&
            (shown.length ? (
              <TrackTable
                tracks={shown}
                showAlbum={view.kind !== 'album'}
                onContext={(e, t) => {
                  e.preventDefault()
                  setCtx({ x: e.clientX, y: e.clientY, track: t })
                }}
              />
            ) : (
              <Empty title={query ? '没有匹配的歌曲' : view.kind === 'liked' ? '还没有喜欢的歌曲' : '这里还没有歌曲'} />
            ))}

          {view.kind === 'albums' && (
            <div className="music-scroll">
              <div className="album-grid">
                {albums.map((a) => (
                  <Card
                    key={a.key}
                    hoverable
                    size="small"
                    onClick={() => setView({ kind: 'album', key: a.key })}
                    cover={
                      <div className="album-art">
                        {a.cover ? <img src={coverUrl(a)} alt="" /> : <span className="album-letter">{a.name.slice(0, 1)}</span>}
                        <Button
                          className="album-play"
                          type="primary"
                          shape="circle"
                          icon={<Icon icon={PlayIcon} />}
                          onClick={(e) => {
                            e.stopPropagation()
                            usePlayer.getState().playQueue(a.tracks.map((t) => t.id))
                          }}
                        />
                      </div>
                    }
                  >
                    <Card.Meta title={a.name} description={`${a.artist} · ${a.tracks.length} 首`} />
                  </Card>
                ))}
              </div>
            </div>
          )}

          {view.kind === 'artists' && (
            <div className="music-scroll">
              <div className="artist-grid">
                {artists.map(([name, list]) => (
                  <Card key={name} hoverable size="small" onClick={() => setView({ kind: 'artist', name })} styles={{ body: { textAlign: 'center' } }}>
                    <Cover src={coverUrl(list.find((t) => t.cover))} size={80} text={name} shape="circle" />
                    <Card.Meta style={{ marginTop: 10 }} title={name} description={`${list.length} 首`} />
                  </Card>
                ))}
              </div>
            </div>
          )}

          {view.kind === 'folders' && (
            <Card size="small" className="music-scroll" styles={{ body: { padding: '0 16px' } }}>
              <List
                dataSource={lib.folders}
                renderItem={(f) => (
                  <List.Item
                    className="folder-row"
                    onClick={() => setView({ kind: 'folder', path: f })}
                    extra={
                      <Flex align="center" gap={12}>
                        <Typography.Text type="secondary">{lib.tracks.filter((t) => t.folder === f).length} 首</Typography.Text>
                        <Tooltip title="移除（不会删除文件）">
                          <Button
                            type="text"
                            icon={<Icon icon={Delete02Icon} />}
                            onClick={(e) => {
                              e.stopPropagation()
                              window.suxin.removeMusicFolder(f)
                            }}
                          />
                        </Tooltip>
                      </Flex>
                    }
                  >
                    <List.Item.Meta avatar={<Icon icon={Folder01Icon} size={22} color="var(--ant-color-primary)" />} title={f.split(/[\/]/).pop()} description={f} />
                  </List.Item>
                )}
              />
            </Card>
          )}
        </section>
      </div>

      <Dropdown open={!!ctx} onOpenChange={(o) => !o && setCtx(null)} menu={{ items: ctxItems, onClick: onCtx }} trigger={['contextMenu']}>
        <div style={{ position: 'fixed', left: ctx?.x ?? 0, top: ctx?.y ?? 0, width: 1, height: 1 }} />
      </Dropdown>

      <Modal title={plDialog?.mode === 'rename' ? '重命名歌单' : '新建歌单'} open={!!plDialog} onCancel={() => setPlDialog(null)} onOk={submitPlaylist} okButtonProps={{ disabled: !plDialog?.name.trim() }} destroyOnHidden>
        <Input autoFocus placeholder="歌单名称" value={plDialog?.name ?? ''} onChange={(e) => plDialog && setPlDialog({ ...plDialog, name: e.target.value })} onPressEnter={submitPlaylist} />
      </Modal>
    </div>
  )
}
