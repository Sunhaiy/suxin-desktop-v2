import { Badge, Menu } from 'antd'
import { CloudIcon, Home01Icon, Mail01Icon, MusicNote03Icon, ScissorRectangleIcon, Settings02Icon, WallpaperIcon } from '@hugeicons/core-free-icons'
import { useLocation, useNavigate } from 'react-router'
import { Icon } from '@/components/Icon'
import { useRecordStatus } from '@/stores/media'

export { BrandMark } from './TopBar'

const routeKey = (path: string) => (path === '/now-playing' ? '/music' : '/' + (path.split('/')[1] ?? ''))

export function Sidebar() {
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const recording = useRecordStatus((s) => s.phase !== 'idle')
  const selected = [routeKey(pathname)]
  const go = ({ key }: { key: string }) => navigate(key)

  return (
    <aside className="sidebar">
      <Menu
        mode="inline"
        selectedKeys={selected}
        onClick={go}
        items={[
          { key: '/', icon: <Icon icon={Home01Icon} />, label: '首页' },
          { key: '/capture', icon: <Icon icon={ScissorRectangleIcon} />, label: recording ? <Badge status="error" text="截图录屏" /> : '截图录屏' },
          { key: '/wallpaper', icon: <Icon icon={WallpaperIcon} />, label: '个性化' },
          { key: '/music', icon: <Icon icon={MusicNote03Icon} />, label: '本地音乐' },
          { key: '/mail', icon: <Icon icon={Mail01Icon} />, label: '邮件' },
          { key: '/cloud', icon: <Icon icon={CloudIcon} />, label: 'Cloud' }
        ]}
      />
      <Menu className="side-bottom" mode="inline" selectedKeys={selected} onClick={go} items={[{ key: '/settings', icon: <Icon icon={Settings02Icon} />, label: '设置' }]} />
    </aside>
  )
}
