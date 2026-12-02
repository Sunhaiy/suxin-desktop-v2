import { Button, Slider, Tooltip } from 'antd'
import {
  FavouriteIcon,
  LeftToRightListBulletIcon,
  NextIcon,
  PauseIcon,
  PlayIcon,
  PreviousIcon,
  RepeatIcon,
  RepeatOffIcon,
  RepeatOne01Icon,
  ShuffleIcon,
  VolumeHighIcon,
  VolumeOffIcon
} from '@hugeicons/core-free-icons'
import { useNavigate } from 'react-router'
import { Cover } from '@/components/common'
import { Icon } from '@/components/Icon'
import { formatTime } from '@/stores/media'
import { coverUrl, useMusic } from '@/stores/music'
import { useCurrentTrack, usePlayer } from '@/stores/player'

export function PlayControls({ large = false }: { large?: boolean }) {
  const p = usePlayer()
  const disabled = !p.queue.length
  const size = large ? 'large' : 'middle'
  const repeatIcon = p.repeat === 'one' ? RepeatOne01Icon : p.repeat === 'all' ? RepeatIcon : RepeatOffIcon
  return (
    <div className="row" style={{ gap: large ? 12 : 4 }}>
      <Tooltip title={p.shuffle ? '随机播放：开' : '随机播放：关'}>
        <Button type="text" shape="circle" className={p.shuffle ? 'on' : ''} icon={<Icon icon={ShuffleIcon} />} onClick={p.toggleShuffle} />
      </Tooltip>
      <Button type="text" shape="circle" size={size} icon={<Icon icon={PreviousIcon} />} onClick={p.prev} disabled={disabled} aria-label="上一首" />
      <Button type="primary" shape="circle" size={size} icon={<Icon icon={p.playing ? PauseIcon : PlayIcon} />} onClick={p.toggle} disabled={disabled} aria-label={p.playing ? '暂停' : '播放'} />
      <Button type="text" shape="circle" size={size} icon={<Icon icon={NextIcon} />} onClick={() => p.next()} disabled={disabled} aria-label="下一首" />
      <Tooltip title={{ off: '不循环', all: '列表循环', one: '单曲循环' }[p.repeat]}>
        <Button type="text" shape="circle" className={p.repeat !== 'off' ? 'on' : ''} icon={<Icon icon={repeatIcon} />} onClick={p.cycleRepeat} />
      </Tooltip>
    </div>
  )
}

export function ProgressBar() {
  const { position, duration, seek, queue } = usePlayer()
  const track = useCurrentTrack()
  const total = duration || track?.duration || 0
  return (
    <div className="progress">
      <span>{formatTime(position)}</span>
      <Slider min={0} max={Math.max(total, 1)} step={0.5} value={Math.min(position, total)} onChange={seek} disabled={!queue.length} tooltip={{ formatter: (v) => formatTime(v ?? 0) }} />
      <span>{formatTime(total)}</span>
    </div>
  )
}

export function LikeButton({ id, size = 'middle' }: { id: string; size?: 'small' | 'middle' }) {
  const liked = useMusic((s) => s.liked.includes(id))
  return (
    <Button
      type="text"
      shape="circle"
      size={size}
      icon={<Icon icon={FavouriteIcon} color={liked ? 'var(--ant-color-error)' : undefined} style={liked ? { fill: 'var(--ant-color-error)' } : undefined} />}
      aria-label={liked ? '取消喜欢' : '喜欢'}
      onClick={(e) => {
        e.stopPropagation()
        window.suxin.setLiked(id, !liked)
      }}
    />
  )
}

export function PlayerBar() {
  const navigate = useNavigate()
  const p = usePlayer()
  const track = useCurrentTrack()

  return (
    <footer className="player">
      <div className="row" style={{ minWidth: 0 }}>
        <Cover src={coverUrl(track)} size={44} text={track?.title ?? '♪'} />
        <div className="grow" style={{ cursor: track ? 'pointer' : undefined }} onClick={() => track && navigate('/now-playing')}>
          <div className="ellipsis">{track?.title ?? '未在播放'}</div>
          <div className="ellipsis muted" style={{ fontSize: 'var(--ant-font-size-sm)' }}>{p.error ?? track?.artist ?? ''}</div>
        </div>
        {track && <LikeButton id={track.id} />}
      </div>
      <div className="center">
        <PlayControls />
        <ProgressBar />
      </div>
      <div className="right">
        <Button type="text" shape="circle" icon={<Icon icon={p.muted ? VolumeOffIcon : VolumeHighIcon} />} onClick={p.toggleMute} aria-label="静音" />
        <Slider style={{ width: 100 }} min={0} max={100} value={p.muted ? 0 : p.volume} onChange={p.setVolume} />
        <Tooltip title="正在播放">
          <Button type="text" shape="circle" icon={<Icon icon={LeftToRightListBulletIcon} />} onClick={() => navigate('/now-playing')} disabled={!track} />
        </Tooltip>
      </div>
    </footer>
  )
}
