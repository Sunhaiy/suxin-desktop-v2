import { Button, Tooltip } from 'antd'
import { Cancel01Icon, Mic01Icon, MicOff01Icon, PauseIcon, PlayIcon, StopIcon } from '@hugeicons/core-free-icons'
import { Icon } from '@/components/Icon'
import { useEffect, useRef, useState } from 'react'
import type { Rect, RecordPhase, RecordSession, RecordStatus } from '@shared/ipc-types'

const view = new URLSearchParams(location.search).get('view')

function fmt(ms: number) {
  const sec = Math.floor(ms / 1000)
  return [Math.floor(sec / 3600), Math.floor((sec % 3600) / 60), sec % 60].map((v) => String(v).padStart(2, '0')).join(':')
}

const MIME = {
  mp4: ['video/mp4;codecs=avc1.640033,mp4a.40.2', 'video/mp4;codecs=avc1,mp4a.40.2', 'video/mp4;codecs=avc1,opus', 'video/mp4'],
  webm: ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm']
}

function pickMime(format: 'mp4' | 'webm') {
  const order = format === 'mp4' ? [...MIME.mp4, ...MIME.webm] : [...MIME.webm, ...MIME.mp4]
  return order.find((m) => MediaRecorder.isTypeSupported(m)) ?? ''
}

const even = (n: number) => Math.max(2, Math.round(n / 2) * 2)

/* Chromium's insertable streams, not yet in lib.dom. */
declare const MediaStreamTrackProcessor: new (init: { track: MediaStreamTrack }) => { readable: ReadableStream<VideoFrame> }
declare const MediaStreamTrackGenerator: new (init: { kind: 'video' }) => MediaStreamTrack & { writable: WritableStream<VideoFrame> }

/** Crops a screen track to a region. Uses insertable streams (no throttling); falls back to a canvas. */
function cropTrack(track: MediaStreamTrack, crop: Rect, fps: number): { track: MediaStreamTrack; width: number; height: number; stop(): void } {
  const s = track.getSettings()
  const W = s.width ?? 1920
  const H = s.height ?? 1080
  // Encoders need even offsets and sizes (4:2:0 chroma).
  const x = Math.min(Math.floor((crop.x * W) / 2) * 2, W - 2)
  const y = Math.min(Math.floor((crop.y * H) / 2) * 2, H - 2)
  const width = Math.min(even(crop.width * W), W - x)
  const height = Math.min(even(crop.height * H), H - y)

  if (typeof MediaStreamTrackProcessor !== 'undefined' && typeof MediaStreamTrackGenerator !== 'undefined') {
    const processor = new MediaStreamTrackProcessor({ track })
    const generator = new MediaStreamTrackGenerator({ kind: 'video' })
    const abort = new AbortController()
    processor.readable
      .pipeThrough(
        new TransformStream<VideoFrame, VideoFrame>({
          transform(frame, ctl) {
            try {
              ctl.enqueue(new VideoFrame(frame, { visibleRect: { x, y, width, height }, displayWidth: width, displayHeight: height }))
            } finally {
              frame.close()
            }
          }
        }),
        { signal: abort.signal }
      )
      .pipeTo(generator.writable, { signal: abort.signal })
      .catch(() => {})
    return { track: generator, width, height, stop: () => abort.abort() }
  }

  const video = document.createElement('video')
  video.srcObject = new MediaStream([track])
  video.muted = true
  video.play()
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')!
  const timer = setInterval(() => ctx.drawImage(video, x, y, width, height, 0, 0, width, height), 1000 / fps)
  const out = canvas.captureStream(fps).getVideoTracks()[0]
  return { track: out, width, height, stop: () => clearInterval(timer) }
}

async function makeThumb(track: MediaStreamTrack): Promise<Uint8Array | null> {
  try {
    const video = document.createElement('video')
    video.srcObject = new MediaStream([track])
    video.muted = true
    await video.play()
    await new Promise((r) => setTimeout(r, 300))
    const w = 480
    const h = Math.round((video.videoHeight / video.videoWidth) * w) || 270
    const c = document.createElement('canvas')
    c.width = w
    c.height = h
    c.getContext('2d')!.drawImage(video, 0, 0, w, h)
    video.srcObject = null
    track.stop()
    const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.82))
    return blob ? new Uint8Array(await blob.arrayBuffer()) : null
  } catch {
    track.stop()
    return null
  }
}

function Bar() {
  const [phase, setPhase] = useState<RecordPhase>('countdown')
  const [count, setCount] = useState(3)
  const [elapsed, setElapsed] = useState(0)
  const [mic, setMic] = useState(false)
  const [label, setLabel] = useState('')
  const api = useRef<{ stop(): void; cancel(): void; pause(): void; resume(): void; toggleMic(): Promise<void> } | null>(null)

  useEffect(() => {
    let cancelled = false
    const cleanups: (() => void)[] = []
    const report = (p: RecordPhase) => {
      setPhase(p)
      window.suxin.recPhase(p)
    }

    ;(async () => {
      const session: RecordSession | null = await window.suxin.getRecordSession()
      if (!session) return window.suxin.recFailed('录制会话丢失')
      const { settings } = session
      setLabel(session.label)
      setMic(settings.mic)

      try {
        // Ask for the screen first, so permission problems show up before the countdown.
        // getUserMedia with the exact desktopCapturer id: getDisplayMedia can pick the wrong
        // monitor on multi-display Windows setups, so it is only the fallback.
        const desktop = (extra: object) => ({ mandatory: { chromeMediaSource: 'desktop', ...extra } }) as unknown as MediaTrackConstraints
        let display: MediaStream
        try {
          display = await navigator.mediaDevices.getUserMedia({
            video: desktop({ chromeMediaSourceId: session.sourceId, maxWidth: session.maxWidth, maxHeight: session.maxHeight, maxFrameRate: settings.fps }),
            audio: settings.systemAudio ? desktop({}) : false
          })
        } catch {
          display = await navigator.mediaDevices.getDisplayMedia({
            video: { frameRate: { ideal: settings.fps, max: settings.fps } },
            audio: settings.systemAudio
          })
        }
        cleanups.push(() => display.getTracks().forEach((t) => t.stop()))
        let video = display.getVideoTracks()[0]
        let { width = 1920, height = 1080 } = video.getSettings()
        if (session.crop) {
          const c = cropTrack(video, session.crop, settings.fps)
          cleanups.push(c.stop)
          video = c.track
          width = c.width
          height = c.height
        }

        // Mixer: system audio + mic (gain 0 when muted), so the mic can be toggled mid-recording.
        const audio = new AudioContext()
        cleanups.push(() => audio.close())
        const dest = audio.createMediaStreamDestination()
        const sys = display.getAudioTracks()[0]
        if (sys) audio.createMediaStreamSource(new MediaStream([sys])).connect(dest)
        const micGain = audio.createGain()
        micGain.gain.value = settings.mic ? 1 : 0
        micGain.connect(dest)
        let micStream: MediaStream | null = null
        const attachMic = async () => {
          if (micStream) return
          micStream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } })
          cleanups.push(() => micStream?.getTracks().forEach((t) => t.stop()))
          audio.createMediaStreamSource(micStream).connect(micGain)
        }
        if (settings.mic) await attachMic().catch(() => setMic(false))

        if (settings.countdown) {
          for (let i = 3; i > 0; i--) {
            if (cancelled) return
            setCount(i)
            await new Promise((r) => setTimeout(r, 1000))
          }
        }
        if (cancelled) return

        const mime = pickMime(settings.format)
        const pixelsPerSec = width * height * settings.fps
        const bpp = { high: 0.1, medium: 0.06, low: 0.035 }[settings.quality]
        const videoBitsPerSecond = Math.round(Math.min(40e6, Math.max(2e6, pixelsPerSec * bpp)))
        const out = new MediaStream([video, dest.stream.getAudioTracks()[0]])
        const recorder = new MediaRecorder(out, { mimeType: mime || undefined, videoBitsPerSecond, audioBitsPerSecond: 160_000 })
        if (!(await window.suxin.recBegin(recorder.mimeType || mime))) throw new Error('无法创建录屏文件')

        // Chunks must reach main in order; serialise the async arrayBuffer() calls.
        let chain = Promise.resolve()
        recorder.ondataavailable = (e) => {
          if (!e.data.size) return
          chain = chain.then(async () => window.suxin.recChunk(new Uint8Array(await e.data.arrayBuffer())))
        }

        let startedAt = 0
        let pausedTotal = 0
        let pausedAt = 0
        const tick = setInterval(() => setElapsed(Date.now() - startedAt - pausedTotal - (pausedAt ? Date.now() - pausedAt : 0)), 250)
        cleanups.push(() => clearInterval(tick))
        const thumbPromise = makeThumb(video.clone())
        let discard = false

        recorder.onstop = async () => {
          clearInterval(tick)
          await chain
          if (discard) {
            cleanups.forEach((f) => f())
            return window.suxin.recFailed('__cancel__')
          }
          report('saving')
          const durationMs = Date.now() - startedAt - pausedTotal - (pausedAt ? Date.now() - pausedAt : 0)
          const thumb = await thumbPromise
          cleanups.forEach((f) => f())
          await window.suxin.recEnd({ durationMs, width, height, thumb })
        }
        // The window/screen went away (window closed, display unplugged).
        display.getVideoTracks()[0].addEventListener('ended', () => recorder.state !== 'inactive' && recorder.stop())

        api.current = {
          stop: () => recorder.state !== 'inactive' && recorder.stop(),
          cancel: () => {
            discard = true
            if (recorder.state !== 'inactive') recorder.stop()
            else window.suxin.recFailed('__cancel__')
          },
          pause: () => {
            if (recorder.state !== 'recording') return
            recorder.pause()
            pausedAt = Date.now()
            report('paused')
          },
          resume: () => {
            if (recorder.state !== 'paused') return
            recorder.resume()
            pausedTotal += Date.now() - pausedAt
            pausedAt = 0
            report('recording')
          },
          toggleMic: async () => {
            const on = micGain.gain.value === 0
            if (on) await attachMic()
            micGain.gain.value = on ? 1 : 0
            setMic(on)
          }
        }
        recorder.start(1000)
        startedAt = Date.now()
        report('recording')
      } catch (err) {
        cleanups.forEach((f) => f())
        const msg = err instanceof Error ? err.message : String(err)
        window.suxin.recFailed(/Permission|NotAllowed/i.test(msg) ? '没有获得屏幕录制权限' : msg)
      }
    })()

    const off = window.suxin.on('record-command', (cmd) => {
      if (!api.current) {
        if (cmd === 'cancel' || cmd === 'stop') {
          cancelled = true
          cleanups.forEach((f) => f())
          window.suxin.recFailed('__cancel__')
        }
        return
      }
      if (cmd === 'stop') api.current.stop()
      else if (cmd === 'cancel') api.current.cancel()
      else if (cmd === 'pause') api.current.pause()
      else if (cmd === 'resume') api.current.resume()
      else if (cmd === 'toggleMic') api.current.toggleMic().catch(() => {})
    })
    return () => {
      off()
    }
  }, [])

  const paused = phase === 'paused'
  if (phase === 'countdown') {
    return (
      <div className="rec-bar">
        <div className="rec-count">{count}</div>
        <span className="grow ellipsis">即将开始录制</span>
        <span className="muted ellipsis" style={{ maxWidth: 150, fontSize: 'var(--ant-font-size-sm)' }}>{label}</span>
        <Tooltip title="取消">
          <Button type="text" icon={<Icon icon={Cancel01Icon} />} onClick={() => window.suxin.recordCommand('cancel')} />
        </Tooltip>
      </div>
    )
  }
  return (
    <div className="rec-bar">
      <div className={`rec-dot${paused ? ' paused' : ''}`} />
      <span className="rec-time">{fmt(elapsed)}</span>
      <span className="muted grow ellipsis" style={{ fontSize: 'var(--ant-font-size-sm)' }}>{phase === 'saving' ? '正在保存…' : paused ? '已暂停' : label}</span>
      <Tooltip title={paused ? '继续' : '暂停'}>
        <Button type="text" icon={<Icon icon={paused ? PlayIcon : PauseIcon} />} onClick={() => window.suxin.recordCommand(paused ? 'resume' : 'pause')} disabled={phase === 'saving'} />
      </Tooltip>
      <Tooltip title={mic ? '关闭麦克风' : '打开麦克风'}>
        <Button type="text" icon={<Icon icon={mic ? Mic01Icon : MicOff01Icon} />} onClick={() => window.suxin.recordCommand('toggleMic')} disabled={phase === 'saving'} />
      </Tooltip>
      <Tooltip title="停止并保存">
        <Button type="primary" danger icon={<Icon icon={StopIcon} />} onClick={() => window.suxin.recordCommand('stop')} disabled={phase === 'saving'}>
          完成
        </Button>
      </Tooltip>
      <Tooltip title="放弃录制">
        <Button type="text" icon={<Icon icon={Cancel01Icon} />} onClick={() => window.suxin.recordCommand('cancel')} disabled={phase === 'saving'} />
      </Tooltip>
    </div>
  )
}

/** Click-through outline around the recorded area; shows the countdown in its centre. */
function Frame() {
  const [status, setStatus] = useState<RecordStatus>({ phase: 'countdown' })
  useEffect(() => window.suxin.on('record-status', setStatus), [])
  return (
    <div className={`rec-frame ${status.phase}`}>
      {status.phase === 'countdown' && <div className="rec-frame-hint">准备录制…</div>}
    </div>
  )
}

export function RecorderWindow() {
  return view === 'frame' ? <Frame /> : <Bar />
}
