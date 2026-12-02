import { Badge, Menu, Tag } from 'antd'
import { Exchange01Icon, Home01Icon, MusicNote03Icon, ScissorRectangleIcon, Settings02Icon, WallpaperIcon } from '@hugeicons/core-free-icons'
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
          {
            key: '/frp',
            icon: <Icon icon={Exchange01Icon} />,
            label: (
              <>
                FRP 穿透 <Tag bordered={false} style={{ marginInlineStart: 6 }}>即将推出</Tag>
              </>
            )
          }
        ]}
      />
      <Menu className="side-bottom" mode="inline" selectedKeys={selected} onClick={go} items={[{ key: '/settings', icon: <Icon icon={Settings02Icon} />, label: '设置' }]} />
    </aside>
  )
}
