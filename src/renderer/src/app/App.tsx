import { useEffect } from 'react'
import { HashRouter, Navigate, Route, Routes, useNavigate } from 'react-router'
import { PlayerBar } from '@/layout/PlayerBar'
import { Sidebar } from '@/layout/Sidebar'
import { TopBar } from '@/layout/TopBar'
import { CapturePage } from '@/pages/Capture'
import { CloudPage } from '@/pages/Cloud'
import { HomePage } from '@/pages/Home'
import { MailPage } from '@/pages/Mail'
import { MusicPage } from '@/pages/Music'
import { NowPlayingPage } from '@/pages/NowPlaying'
import { SettingsPage } from '@/pages/Settings'
import { WallpaperPage } from '@/pages/Wallpaper'
import { useCaptureHistory } from '@/stores/captures'
import { useRecording, useWallpaperState } from '@/stores/media'
import { useMusicLibrary } from '@/stores/music'
import { usePlayerEngine } from '@/stores/player'

function Shell() {
  const navigate = useNavigate()
  usePlayerEngine()
  // Start every data subscription once so search and pages see live data.
  useMusicLibrary()
  useCaptureHistory()
  useWallpaperState()
  useRecording()

  useEffect(() => window.suxin.on('navigate', (path) => navigate(path)), [navigate])

  return (
    <div className="app">
      <TopBar />
      <Sidebar />
      <div className="main">
        <main className="content">
          <Routes>
            <Route path="/" element={<HomePage />} />
            <Route path="/capture" element={<CapturePage />} />
            <Route path="/recorder" element={<Navigate to="/capture" replace />} />
            <Route path="/wallpaper" element={<WallpaperPage />} />
            <Route path="/music" element={<MusicPage />} />
            <Route path="/now-playing" element={<NowPlayingPage />} />
            <Route path="/mail" element={<MailPage />} />
            <Route path="/cloud" element={<CloudPage />} />
            <Route path="/frp" element={<Navigate to="/cloud" replace />} />
            <Route path="/settings" element={<SettingsPage />} />
          </Routes>
        </main>
        <PlayerBar />
      </div>
    </div>
  )
}

export function App() {
  return (
    <HashRouter>
      <Shell />
    </HashRouter>
  )
}
