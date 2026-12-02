import { Button, Card, Col, Row } from 'antd'
import { FullScreenIcon, PauseIcon, PlayIcon, RecordIcon, SquareDashedIcon, StopIcon, WallpaperIcon } from '@hugeicons/core-free-icons'
import { useNavigate } from 'react-router'
import { ActionCard, Empty, Kbd, PageHeader, SectionTitle } from '@/components/common'
import { CaptureCard } from '@/pages/Capture'
import { useCaptures } from '@/stores/captures'
import { useRecordStatus, useWallpapers } from '@/stores/media'
import { useSystem } from '@/stores/system'

const week = ['日', '一', '二', '三', '四', '五', '六']
function greeting() {
  const h = new Date().getHours()
  return h < 5 ? '夜深了' : h < 11 ? '早上好' : h < 13 ? '中午好' : h < 18 ? '下午好' : '晚上好'
}

export function HomePage() {
  const navigate = useNavigate()
  const { settings, system } = useSystem()
  const hotkeys = settings?.hotkeys
  const items = useCaptures((s) => s.items)
  const wp = useWallpapers()
  const rec = useRecordStatus()
  const now = new Date()
  const primary = system?.displays.find((d) => d.primary)
  const hasWallpaper = Object.keys(wp.assign).length > 0
  const recording = rec.phase !== 'idle'
  const name = settings?.profile.name

  return (
    <div className="page">
      <PageHeader title={name ? `${greeting()}，${name}` : greeting()} sub={`${now.getMonth() + 1}月${now.getDate()}日 星期${week[now.getDay()]}`} />

      <Row gutter={[12, 12]}>
        <Col span={6}>
          <ActionCard icon={SquareDashedIcon} title="区域截图" desc={hotkeys && <Kbd combo={hotkeys.captureRegion} />} onClick={() => window.suxin.startCapture('region')} />
        </Col>
        <Col span={6}>
          <ActionCard icon={FullScreenIcon} title="全屏截图" desc={hotkeys && <Kbd combo={hotkeys.captureFull} />} onClick={() => window.suxin.startCapture('full')} />
        </Col>
        <Col span={6}>
          <ActionCard
            danger
            icon={recording ? StopIcon : RecordIcon}
            title={recording ? '停止录屏' : '开始录屏'}
            desc={recording ? rec.label : hotkeys && <Kbd combo={hotkeys.toggleRecord} />}
            onClick={() => (recording ? window.suxin.recordCommand('stop') : window.suxin.startRecording({ kind: 'display', displayId: primary?.id }))}
          />
        </Col>
        <Col span={6}>
          <ActionCard
            icon={!hasWallpaper ? WallpaperIcon : wp.paused ? PlayIcon : PauseIcon}
            title={!hasWallpaper ? '个性化' : wp.paused ? '继续壁纸' : '暂停壁纸'}
            desc={!hasWallpaper ? '未设置' : wp.paused ? '已暂停' : '播放中'}
            onClick={() => (hasWallpaper ? window.suxin.setWallpaperOptions({ paused: !wp.paused }) : navigate('/wallpaper'))}
          />
        </Col>
      </Row>

      <SectionTitle extra={items.length > 0 && <Button type="link" onClick={() => navigate('/capture')}>全部</Button>}>最近</SectionTitle>
      {items.length ? (
        <div className="thumb-grid">
          {items.slice(0, 8).map((c) => (
            <CaptureCard key={c.id} item={c} />
          ))}
        </div>
      ) : (
        <Card><Empty title="还没有截图或录屏" /></Card>
      )}
    </div>
  )
}
