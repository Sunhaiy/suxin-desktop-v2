import { Alert, App, Button, Card, Divider, Dropdown, Flex, Input, Modal, Segmented, Select, Slider, Switch, Tabs, Tag, Typography } from 'antd'
import { Add01Icon, Delete02Icon, File01Icon, Folder01Icon, Globe02Icon, Link01Icon, PauseIcon, PlayIcon } from '@hugeicons/core-free-icons'
import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import { Empty, PageHeader, SectionTitle } from '@/components/common'
import { Icon } from '@/components/Icon'
import { MonitorPicker } from '@/components/MonitorPicker'
import { useWallpapers, wpUrl } from '@/stores/media'
import { useSystem } from '@/stores/system'
import type { WallpaperFit, WallpaperItem, WallpaperProps, WallpaperType } from '@shared/ipc-types'

const typeLabel: Record<WallpaperType, string> = { video: '视频', web: '网页', image: '图片轮播' }
const fitLabel: Record<WallpaperFit, string> = { cover: '填充', contain: '适应', fill: '拉伸', center: '居中' }

const builtinLook: Record<string, string> = {
  'builtin-aurora': 'radial-gradient(60% 80% at 20% 30%, #19e6b4aa, transparent), radial-gradient(60% 70% at 80% 20%, #3b6cffaa, transparent), radial-gradient(50% 60% at 50% 100%, #b23bffaa, transparent), #050816',
  'builtin-stardust': 'radial-gradient(ellipse at 30% 20%, #1f2d52, #070910 70%)',
  'builtin-clock': 'linear-gradient(120deg, #1d2b64, #5b2a86, #c94b4b)'
}

/** Still preview; web wallpapers render live (scaled down) when `live`. */
export function WallpaperPreview({ item, live = false, className }: { item: WallpaperItem; live?: boolean; className?: string }) {
  const videoRef = useRef<HTMLVideoElement>(null)
  useEffect(() => {
    const v = videoRef.current
    if (!v) return
    if (live) v.play().catch(() => {})
    else v.pause()
  }, [live])

  if (item.type === 'video') return <video ref={videoRef} className={className} src={wpUrl(item.id) + '#t=1'} muted loop preload="metadata" playsInline />
  if (item.type === 'image') return <img className={className} src={wpUrl(item.id, '0')} alt="" draggable={false} loading="lazy" />
  const look = builtinLook[item.id]
  const src = /^https?:/i.test(item.source) ? item.source : wpUrl(item.id, encodeURIComponent(item.source.split(/[\\/]/).pop()!))
  return (
    <div className={`wp-web ${className ?? ''}`} style={{ background: look ?? 'var(--ant-color-fill-secondary)' }}>
      {live ? <iframe src={src} sandbox="allow-scripts" tabIndex={-1} title={item.name} /> : !look && <Icon icon={Globe02Icon} size={28} className="muted" />}
    </div>
  )
}

export function WallpaperPage() {
  const { message } = App.useApp()
  const wp = useWallpapers()
  const displays = useSystem((s) => s.system?.displays ?? [])
  const [params] = useSearchParams()
  const [display, setDisplay] = useState<number | null>(displays.find((d) => d.primary)?.id ?? displays[0]?.id ?? null)
  const [selectedId, setSelectedId] = useState<string | null>(params.get('select'))
  const [hover, setHover] = useState<string | null>(null)
  const [filter, setFilter] = useState<'all' | WallpaperType>('all')
  const [urlOpen, setUrlOpen] = useState(false)
  const [url, setUrl] = useState('https://')
  const [tab, setTab] = useState<'software' | 'hardware'>('software')

  useEffect(() => {
    const s = params.get('select')
    if (s) setSelectedId(s)
  }, [params])

  const byId = (id?: string | null) => wp.items.find((i) => i.id === id)
  const current = display != null ? byId(wp.assign[String(display)]) : undefined
  const selected = byId(selectedId) ?? current ?? wp.items[0]
  const list = wp.items.filter((w) => filter === 'all' || w.type === filter)
  const displayName = displays.find((d) => d.id === display)?.label ?? '显示器'
  const apply = (w: WallpaperItem | null) => display != null && window.suxin.applyWallpaper(display, w?.id ?? null)
  const setProps = (p: Partial<WallpaperProps>) => selected && window.suxin.updateWallpaper(selected.id, { props: p })
  const errText = (e: unknown) => String((e as Error).message).replace(/^.*Error: /, '')
  const add = async (kind: 'files' | 'folder' | 'url') => {
    try {
      const added = await window.suxin.addWallpapers(kind, kind === 'url' ? url : undefined)
      if (added[0]) setSelectedId(added[0].id)
      setUrlOpen(false)
    } catch (e) {
      message.warning(errText(e))
    }
  }
  const anyActive = Object.keys(wp.assign).length > 0
  const status = wp.paused ? '已暂停' : wp.autoPaused === 'fullscreen' ? '全屏应用中，已暂停' : wp.autoPaused === 'battery' ? '使用电池，已暂停' : '播放中'

  return (
    <div className="page">
      <PageHeader title="个性化">
        {tab === 'software' && anyActive && (
          <Button icon={<Icon icon={wp.paused ? PlayIcon : PauseIcon} />} onClick={() => window.suxin.setWallpaperOptions({ paused: !wp.paused })}>
            {wp.paused ? '继续' : '暂停'}
          </Button>
        )}
        {tab === 'software' && (
          <Dropdown
            menu={{
              items: [
                { key: 'files', icon: <Icon icon={File01Icon} />, label: '选择文件' },
                { key: 'folder', icon: <Icon icon={Folder01Icon} />, label: '选择文件夹' },
                { key: 'url', icon: <Icon icon={Link01Icon} />, label: '网页地址' }
              ],
              onClick: ({ key }) => (key === 'url' ? setUrlOpen(true) : add(key as 'files'))
            }}
          >
            <Button type="primary" icon={<Icon icon={Add01Icon} />}>添加</Button>
          </Dropdown>
        )}
      </PageHeader>

      <Tabs
        activeKey={tab}
        onChange={(k) => setTab(k as 'software' | 'hardware')}
        items={[
          {
            key: 'software',
            label: '软件',
            children: (
              <>
                {!wp.supported && <Alert type="error" showIcon title="没有找到桌面图层，动态壁纸暂时无法显示。" style={{ marginBottom: 16 }} />}

                <Card>
                  <Flex align="center" gap={24}>
                  <MonitorPicker
                    selected={display}
                    onSelect={setDisplay}
                    height={80}
                    content={(id) => {
                      const w = byId(wp.assign[String(id)])
                      return w ? <WallpaperPreview item={w} className="monitor-fill" /> : null
                    }}
                  />
                  <Flex vertical gap={4} className="grow">
                    <Typography.Text type="secondary">{displayName}</Typography.Text>
                    <Typography.Title level={5} style={{ margin: 0 }}>{current?.name ?? '未设置'}</Typography.Title>
                    {current && <Tag color={wp.paused || wp.autoPaused ? 'warning' : 'success'} bordered={false} style={{ alignSelf: 'flex-start' }}>{status}</Tag>}
                  </Flex>
                  {current && <Button onClick={() => apply(null)}>恢复系统壁纸</Button>}
                  </Flex>
                </Card>

                <div className="wp-columns">
                  <div>
                    <Flex style={{ margin: '28px 0 12px' }}>
                      <Segmented
                        value={filter}
                        onChange={(v) => setFilter(v as typeof filter)}
                        options={[
                          { value: 'all', label: '全部' },
                          { value: 'video', label: '视频' },
                          { value: 'web', label: '网页' },
                          { value: 'image', label: '图片轮播' }
                        ]}
                      />
                    </Flex>
                    {list.length === 0 ? (
                      <Card><Empty title="暂无壁纸" /></Card>
                    ) : (
                      <div className="thumb-grid">
                        {list.map((w) => {
                          const using = Object.values(wp.assign).includes(w.id)
                          return (
                            <Card
                              key={w.id}
                              hoverable
                              size="small"
                              className={w.id === selected?.id ? 'card-selected' : undefined}
                              onClick={() => setSelectedId(w.id)}
                              onDoubleClick={() => apply(w)}
                              onMouseEnter={() => setHover(w.id)}
                              onMouseLeave={() => setHover(null)}
                              cover={
                                <div className="thumb">
                                  <WallpaperPreview item={w} live={hover === w.id} />
                                  {using && <Tag className="tag-left" color="success" bordered={false}>使用中</Tag>}
                                </div>
                              }
                            >
                              <Card.Meta title={w.name} description={`${typeLabel[w.type]}${w.builtin ? ' · 内置' : w.type === 'image' ? ` · ${w.images?.length ?? 0} 张` : ''}`} />
                            </Card>
                          )
                        })}
                      </div>
                    )}
                  </div>

                  {selected && (
                    <Card className="wp-props" cover={<div className="wp-props-preview"><WallpaperPreview key={selected.id} item={selected} live /></div>}>
                      <Card.Meta title={selected.name} description={typeLabel[selected.type]} style={{ marginBottom: 14 }} />
                      <Button type="primary" block disabled={selected.id === current?.id || display == null} onClick={() => apply(selected)}>
                        {selected.id === current?.id ? '使用中' : `应用到 ${displayName}`}
                      </Button>
                      <Divider style={{ margin: '16px 0 4px' }} />
                      {selected.type !== 'web' && (
                        <div className="prop-row">
                          <span>填充</span>
                          <Select style={{ width: 100 }} value={selected.props.fit} onChange={(v) => setProps({ fit: v })} options={(Object.keys(fitLabel) as WallpaperFit[]).map((f) => ({ value: f, label: fitLabel[f] }))} />
                        </div>
                      )}
                      {selected.type === 'video' && (
                        <>
                          <div className="prop-row">
                            <span>静音</span>
                            <Switch checked={selected.props.muted} onChange={(v) => setProps({ muted: v })} />
                          </div>
                          <div className="prop-row">
                            <span>音量</span>
                            <Slider style={{ width: 120 }} disabled={selected.props.muted} value={selected.props.volume} onChange={(v) => setProps({ volume: v })} />
                          </div>
                          <div className="prop-row">
                            <span>速度</span>
                            <Select style={{ width: 100 }} value={selected.props.speed} onChange={(v) => setProps({ speed: v })} options={[0.5, 0.75, 1, 1.25, 1.5, 2].map((s) => ({ value: s, label: `${s}x` }))} />
                          </div>
                        </>
                      )}
                      {selected.type === 'web' && (
                        <div className="prop-row">
                          <span>静音</span>
                          <Switch checked={selected.props.muted} onChange={(v) => setProps({ muted: v })} />
                        </div>
                      )}
                      {selected.type === 'image' && (
                        <div className="prop-row">
                          <span>切换间隔</span>
                          <Select style={{ width: 100 }} value={selected.props.interval} onChange={(v) => setProps({ interval: v })} options={[1, 5, 10, 30, 60, 180].map((m) => ({ value: m, label: `${m} 分钟` }))} />
                        </div>
                      )}
                      <Divider style={{ margin: '4px 0' }} />
                      <div className="prop-row">
                        <span>全屏应用时暂停</span>
                        <Switch checked={wp.pauseOnFullscreen} onChange={(v) => window.suxin.setWallpaperOptions({ pauseOnFullscreen: v })} />
                      </div>
                      <div className="prop-row">
                        <span>使用电池时暂停</span>
                        <Switch checked={wp.pauseOnBattery} onChange={(v) => window.suxin.setWallpaperOptions({ pauseOnBattery: v })} />
                      </div>
                      {!selected.builtin && (
                        <Button type="text" danger icon={<Icon icon={Delete02Icon} />} style={{ marginTop: 8, alignSelf: 'flex-start' }} onClick={() => window.suxin.removeWallpaper(selected.id).then(() => setSelectedId(null))}>
                          移除
                        </Button>
                      )}
                    </Card>
                  )}
                </div>
              </>
            )
          },
          {
            key: 'hardware',
            label: '硬件',
            children: (
              <Card>
                <Empty title="硬件个性化" desc="日后开放，敬请期待" />
              </Card>
            )
          }
        ]}
      />

      <Modal title="添加网页壁纸" open={urlOpen} onCancel={() => setUrlOpen(false)} onOk={() => add('url')} okText="添加" destroyOnHidden>
        <Input value={url} onChange={(e) => setUrl(e.target.value)} onPressEnter={() => add('url')} prefix={<Icon icon={Link01Icon} className="muted" />} />
      </Modal>
    </div>
  )
}
