import { Button, Card, Col, Divider, Drawer, Flex, Form, Input, Modal, Row, Segmented, Select, Space, Spin, Switch, Tag, Tooltip, Typography } from 'antd'
import {
  AppWindowIcon,
  Copy01Icon,
  Delete02Icon,
  FolderOpenIcon,
  FullScreenIcon,
  Mic01Icon,
  MicOff01Icon,
  PinIcon,
  PlayIcon,
  RecordIcon,
  Settings02Icon,
  SquareDashedIcon,
  StopIcon,
  Timer02Icon,
  VolumeHighIcon,
  VolumeOffIcon
} from '@hugeicons/core-free-icons'
import type { IconSvgElement } from '@hugeicons/react'
import { useEffect, useState } from 'react'
import { ActionCard, Empty, Kbd, PageHeader, SectionTitle } from '@/components/common'
import { Icon } from '@/components/Icon'
import { MonitorPicker } from '@/components/MonitorPicker'
import { formatBytes, formatWhen, isToday, thumbUrl, useCaptureHistory } from '@/stores/captures'
import { formatTime, useRecordStatus } from '@/stores/media'
import { useSystem } from '@/stores/system'
import type { CaptureItem, CaptureItemAction, CaptureMode, RecordSettings, WindowSource } from '@shared/ipc-types'

export function CaptureCard({ item }: { item: CaptureItem }) {
  const act = (a: CaptureItemAction) => window.suxin.captureItemAction(item.id, a)
  const video = item.kind === 'video'
  const actions: [CaptureItemAction, string, IconSvgElement][] = video
    ? [['open', '播放', PlayIcon], ['reveal', '打开位置', FolderOpenIcon], ['delete', '删除', Delete02Icon]]
    : [['copy', '复制', Copy01Icon], ['pin', '钉到桌面', PinIcon], ['reveal', '打开位置', FolderOpenIcon], ['delete', '删除', Delete02Icon]]
  return (
    <Card
      hoverable
      size="small"
      onDoubleClick={() => act('open')}
      cover={
        <div className={`thumb${video ? '' : ' contain'}`}>
          <img src={thumbUrl(item.id)} alt="" draggable={false} loading="lazy" onError={(e) => (e.currentTarget.style.visibility = 'hidden')} />
          {video && <span className="duration">{formatTime(item.duration ?? 0)}</span>}
          {(video || item.pinned) && <Tag className="tag-left" color={video ? 'error' : 'processing'} bordered={false}>{video ? '录屏' : '已钉'}</Tag>}
        </div>
      }
      actions={actions.map(([a, label, icon]) => (
        <Tooltip key={a} title={label}>
          <Icon icon={icon} onClick={(e) => { e.stopPropagation(); act(a) }} />
        </Tooltip>
      ))}
    >
      <Card.Meta title={<Typography.Text ellipsis style={{ fontWeight: 'inherit' }}>{item.name}</Typography.Text>} description={`${formatWhen(item.createdAt)} · ${item.width}×${item.height} · ${formatBytes(item.size)}`} />
    </Card>
  )
}

function WindowPicker({ open, onClose, onPick }: { open: boolean; onClose(): void; onPick(w: WindowSource): void }) {
  const [list, setList] = useState<WindowSource[] | null>(null)
  useEffect(() => {
    if (open) window.suxin.listWindowSources().then(setList)
    else setList(null)
  }, [open])
  return (
    <Modal title="选择要录制的窗口" open={open} onCancel={onClose} footer={null} width={820} destroyOnHidden>
      {!list ? (
        <div style={{ padding: 40, textAlign: 'center' }}><Spin /></div>
      ) : list.length === 0 ? (
        <Empty title="没有可录制的窗口" />
      ) : (
        <div className="window-grid">
          {list.map((w) => (
            <Card key={w.id} hoverable size="small" onClick={() => onPick(w)} cover={<img className="window-thumb" src={w.thumbnail} alt="" />}>
              <Typography.Text ellipsis>{w.name}</Typography.Text>
            </Card>
          ))}
        </div>
      )}
    </Modal>
  )
}

type Source = 'display' | 'region' | 'window'
type Filter = 'all' | 'image' | 'video' | 'pinned' | 'today'

export function CapturePage() {
  const { settings, updateSettings, system } = useSystem()
  const { items, loaded } = useCaptureHistory()
  const rec = useRecordStatus()
  const [filter, setFilter] = useState<Filter>('all')
  const [drawer, setDrawer] = useState(false)
  const [source, setSource] = useState<Source>('display')
  const [display, setDisplay] = useState<number | null>(system?.displays.find((d) => d.primary)?.id ?? null)
  const [picker, setPicker] = useState(false)

  if (!settings) return null
  const r = settings.record
  const setRec = (patch: Partial<RecordSettings>) => updateSettings({ record: { ...r, ...patch } })
  const capture = (mode: CaptureMode, delayMs?: number) => window.suxin.startCapture(mode, delayMs)
  const busy = rec.phase !== 'idle'

  const start = () => {
    if (source === 'window') return setPicker(true)
    if (source === 'region') return window.suxin.startRecording({ kind: 'region' })
    window.suxin.startRecording({ kind: 'display', displayId: display ?? undefined })
  }

  const list = items.filter((c) =>
    filter === 'image' ? c.kind === 'image' : filter === 'video' ? c.kind === 'video' : filter === 'pinned' ? c.pinned : filter === 'today' ? isToday(c.createdAt) : true
  )
  const pickDir = async (key: 'captureDir' | 'recordDir') => {
    const dir = await window.suxin.pickFolder(settings[key])
    if (dir) updateSettings({ [key]: dir })
  }

  return (
    <div className="page">
      <PageHeader title="截图录屏">
        <Button icon={<Icon icon={Settings02Icon} />} onClick={() => setDrawer(true)}>设置</Button>
      </PageHeader>

      <div className="studio">
        <Card title="截图">
          <Row gutter={[12, 12]}>
            <Col span={12}><ActionCard icon={SquareDashedIcon} title="区域" desc={<Kbd combo={settings.hotkeys.captureRegion} />} onClick={() => capture('region')} /></Col>
            <Col span={12}><ActionCard icon={AppWindowIcon} title="窗口" desc="单击窗口选中" onClick={() => capture('window')} /></Col>
            <Col span={12}><ActionCard icon={FullScreenIcon} title="全屏" desc={<Kbd combo={settings.hotkeys.captureFull} />} onClick={() => capture('full')} /></Col>
            <Col span={12}><ActionCard icon={Timer02Icon} title="延时 3 秒" desc="倒计时后开始" onClick={() => capture('region', 3000)} /></Col>
          </Row>
        </Card>

        <Card
          title="录屏"
          extra={
            <Segmented<Source>
              value={source}
              onChange={setSource}
              options={[
                { value: 'display', label: '全屏' },
                { value: 'region', label: '区域' },
                { value: 'window', label: '窗口' }
              ]}
            />
          }
        >
          <div className="rec-target">
            {source === 'display' ? <MonitorPicker selected={display} onSelect={setDisplay} height={72} /> : <span className="muted">{source === 'region' ? '开始后在屏幕上框选区域' : '开始后选择窗口'}</span>}
          </div>
          <Flex align="center" gap={12}>
            <Space size={4}>
              <Tooltip title="系统声音">
                <Button type="text" className={r.systemAudio ? 'on' : ''} icon={<Icon icon={r.systemAudio ? VolumeHighIcon : VolumeOffIcon} />} onClick={() => setRec({ systemAudio: !r.systemAudio })} />
              </Tooltip>
              <Tooltip title="麦克风">
                <Button type="text" className={r.mic ? 'on' : ''} icon={<Icon icon={r.mic ? Mic01Icon : MicOff01Icon} />} onClick={() => setRec({ mic: !r.mic })} />
              </Tooltip>
            </Space>
            <Typography.Text type={rec.error && !busy ? 'danger' : 'secondary'} className="grow" ellipsis>{busy ? rec.label : rec.error ?? `${r.format.toUpperCase()} · ${r.fps} fps`}</Typography.Text>
            {busy ? (
              <Button type="primary" danger icon={<Icon icon={StopIcon} />} loading={rec.phase === 'saving'} onClick={() => window.suxin.recordCommand('stop')}>停止</Button>
            ) : (
              <Button type="primary" danger icon={<Icon icon={RecordIcon} />} onClick={start}>开始录制</Button>
            )}
          </Flex>
        </Card>
      </div>

      <SectionTitle
        extra={
        <Segmented<Filter>
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'all', label: '全部' },
            { value: 'image', label: '截图' },
            { value: 'video', label: '录屏' },
            { value: 'pinned', label: '已钉' },
            { value: 'today', label: '今天' }
          ]}
        />
        }
      >
        历史
      </SectionTitle>
      {loaded && list.length === 0 ? (
        <Card><Empty title="暂无内容" /></Card>
      ) : (
        <div className="thumb-grid">
          {list.map((c) => (
            <CaptureCard key={c.id} item={c} />
          ))}
        </div>
      )}

      <WindowPicker
        open={picker}
        onClose={() => setPicker(false)}
        onPick={(w) => {
          setPicker(false)
          window.suxin.startRecording({ kind: 'window', sourceId: w.id, name: w.name })
        }}
      />

      <Drawer title="截图录屏设置" open={drawer} onClose={() => setDrawer(false)} size={420}>
        <Form layout="vertical">
          <Form.Item label="截图自动保存" extra="关闭后只复制到剪贴板">
            <Switch checked={settings.autoSave} onChange={(v) => updateSettings({ autoSave: v })} />
          </Form.Item>
          <Form.Item label="截图保存位置">
            <Space.Compact style={{ width: '100%' }}>
              <Input value={settings.captureDir} readOnly />
              <Button onClick={() => pickDir('captureDir')}>更改</Button>
            </Space.Compact>
          </Form.Item>
          <Form.Item label="图片格式">
            <Segmented value={settings.captureFormat} onChange={(v) => updateSettings({ captureFormat: v as 'png' })} options={[{ value: 'png', label: 'PNG' }, { value: 'jpg', label: 'JPG' }]} />
          </Form.Item>
          <Divider />
          <Form.Item label="录屏保存位置">
            <Space.Compact style={{ width: '100%' }}>
              <Input value={settings.recordDir} readOnly />
              <Button onClick={() => pickDir('recordDir')}>更改</Button>
            </Space.Compact>
          </Form.Item>
          <Space size="large" wrap>
            <Form.Item label="格式">
              <Segmented value={r.format} onChange={(v) => setRec({ format: v as 'mp4' })} options={[{ value: 'mp4', label: 'MP4' }, { value: 'webm', label: 'WebM' }]} />
            </Form.Item>
            <Form.Item label="帧率">
              <Segmented value={r.fps} onChange={(v) => setRec({ fps: v as 30 })} options={[{ value: 30, label: '30' }, { value: 60, label: '60' }]} />
            </Form.Item>
            <Form.Item label="画质">
              <Select style={{ width: 90 }} value={r.quality} onChange={(v) => setRec({ quality: v })} options={[{ value: 'high', label: '高' }, { value: 'medium', label: '中' }, { value: 'low', label: '低' }]} />
            </Form.Item>
          </Space>
          <Form.Item label="开始前倒计时 3 秒">
            <Switch checked={r.countdown} onChange={(v) => setRec({ countdown: v })} />
          </Form.Item>
          <Divider />
          <Form.Item label="截图时的按键">
            <Flex vertical gap={8}>
              {[
                ['复制并关闭', 'Enter'],
                ['另存为', 'Ctrl+S'],
                ['钉到桌面', 'Ctrl+T'],
                ['撤销', 'Ctrl+Z'],
                ['复制色值', 'C'],
                ['退出', 'Esc']
              ].map(([label, key]) => (
                <Flex key={label} justify="space-between">
                  <span>{label}</span>
                  <Kbd combo={key} />
                </Flex>
              ))}
            </Flex>
          </Form.Item>
        </Form>
      </Drawer>
    </div>
  )
}
