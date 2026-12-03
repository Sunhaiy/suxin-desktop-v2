import { app, nativeTheme, screen, systemPreferences } from 'electron'
import { getSettings } from './store'
import { registerHotkeys } from './hotkeys'
import { applySettingsSideEffects, registerIpc } from './ipc'
import { createTray } from './tray'
import { broadcast, getSystemInfo } from './windows/common'
import { createMainWindow, markQuitting, refreshTitleBarOverlay, showMainWindow } from './windows/mainWindow'
import { shutdownOverlays, warmOverlays } from './windows/captureOverlay'
import { globalShortcut } from 'electron'
import { registerProtocol, registerSchemes } from './protocol'
import { initWallpapers, shutdownWallpapers } from './modules/wallpaper/manager'
import { initMusic } from './modules/music/library'
import { initSsh, shutdownSsh } from './modules/cloud/ssh'
import { initObs, shutdownObs } from './modules/record/obs'
import { initMail } from './modules/mail/manager'

registerSchemes()

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => showMainWindow())

  app.whenReady().then(() => {
    app.setAppUserModelId('com.suxin.desktop')
    const settings = getSettings()
    applySettingsSideEffects(settings)
    registerProtocol()
    registerIpc()
    initMusic()
    initWallpapers()
    initSsh()
    initObs()
    initMail()
    createMainWindow()
    createTray()
    const failed = registerHotkeys(settings.hotkeys)
    if (failed.length) console.warn('[hotkeys] failed to register:', failed.join(', '))
    setTimeout(() => warmOverlays(), 1000)

    const pushSystem = () => {
      refreshTitleBarOverlay()
      broadcast('system-changed', getSystemInfo())
    }
    nativeTheme.on('updated', pushSystem)
    systemPreferences.on('accent-color-changed', pushSystem)
    screen.on('display-added', pushSystem)
    screen.on('display-removed', pushSystem)
    screen.on('display-metrics-changed', pushSystem)
  })

  app.on('before-quit', () => markQuitting())
  app.on('will-quit', () => {
    globalShortcut.unregisterAll()
    shutdownWallpapers()
    shutdownSsh()
    shutdownObs()
    shutdownOverlays()
  })
  // Stay alive in the tray when all windows are closed.
  app.on('window-all-closed', () => {})
}
