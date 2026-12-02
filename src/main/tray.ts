import { app, Menu, Tray } from 'electron'
import { createAppIcon } from './icon'
import { openCaptureOverlay } from './windows/captureOverlay'
import { isRecording, onRecordStatus, startRecording, stopRecording } from './modules/record/recorder'
import { getWallpaperState, onWallpaperState, setWallpaperOptions } from './modules/wallpaper/manager'
import { showMainWindow, markQuitting } from './windows/mainWindow'
import { broadcast, getAccentColor } from './windows/common'

let tray: Tray | null = null

function rebuild() {
  if (!tray) return
  const recording = isRecording()
  const wp = getWallpaperState()
  tray.setToolTip(recording ? '素心桌面 · 正在录屏' : '素心桌面')
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: '截图', click: () => openCaptureOverlay('region') },
      recording
        ? { label: '停止录屏并保存', click: () => stopRecording() }
        : { label: '开始录屏', click: () => startRecording({ kind: 'display' }, () => openCaptureOverlay('record')) },
      { type: 'separator' },
      {
        label: '暂停动态壁纸',
        type: 'checkbox',
        checked: wp.paused,
        enabled: Object.keys(wp.assign).length > 0,
        click: (item) => setWallpaperOptions({ paused: item.checked })
      },
      { type: 'separator' },
      { label: '播放 / 暂停', click: () => broadcast('player-command', 'playPause') },
      { label: '上一首', click: () => broadcast('player-command', 'prev') },
      { label: '下一首', click: () => broadcast('player-command', 'next') },
      { type: 'separator' },
      { label: '打开主界面', click: () => showMainWindow() },
      {
        label: '退出',
        click: () => {
          markQuitting()
          app.quit()
        }
      }
    ])
  )
}

export function createTray() {
  tray = new Tray(createAppIcon(32, getAccentColor()))
  tray.on('click', () => showMainWindow())
  onRecordStatus(rebuild)
  onWallpaperState(rebuild)
  rebuild()
  return tray
}
