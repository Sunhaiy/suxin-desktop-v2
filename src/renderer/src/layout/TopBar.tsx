import { App, Avatar, Button, Divider, Flex, Input, Popover, Typography, Upload } from 'antd'
import { Delete02Icon, Image01Icon, UserIcon } from '@hugeicons/core-free-icons'
import { useState } from 'react'
import { Icon } from '@/components/Icon'
import { useSystem } from '@/stores/system'
import { GlobalSearch } from './GlobalSearch'

export function BrandMark({ size = 28 }: { size?: number }) {
  return (
    <Avatar shape="square" size={size} style={{ background: 'var(--ant-color-primary)', flexShrink: 0 }}>
      <svg width={size * 0.58} height={size * 0.58} viewBox="0 0 24 24" fill="none" aria-hidden style={{ verticalAlign: 'middle' }}>
        <circle cx="12" cy="12" r="8.5" stroke="#fff" strokeWidth="2" />
        <path d="M12 3.5a8.5 8.5 0 0 1 0 17a5 5 0 0 1 0-10a3.5 3.5 0 0 0 0-7z" fill="#fff" />
      </svg>
    </Avatar>
  )
}

/** Crops the picked image to a centred square and downsizes it, so it fits in settings. */
async function toAvatar(file: File): Promise<string> {
  const bmp = await createImageBitmap(file)
  const side = Math.min(bmp.width, bmp.height)
  const c = document.createElement('canvas')
  c.width = c.height = 160
  c.getContext('2d')!.drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, 160, 160)
  bmp.close()
  return c.toDataURL('image/jpeg', 0.88)
}

export function UserAvatar({ size = 32 }: { size?: number }) {
  const profile = useSystem((s) => s.settings?.profile)
  return (
    <Avatar size={size} src={profile?.avatar ?? undefined} style={profile?.avatar ? undefined : { background: 'var(--ant-color-primary)' }} icon={!profile?.name && !profile?.avatar ? <Icon icon={UserIcon} /> : undefined}>
      {profile?.name?.slice(0, 1)}
    </Avatar>
  )
}

function ProfileCard() {
  const { message } = App.useApp()
  const { settings, updateSettings } = useSystem()
  const [name, setName] = useState(settings?.profile.name ?? '')
  const profile = settings?.profile
  if (!profile) return null
  return (
    <Flex vertical gap={12} style={{ width: 240 }}>
      <Flex align="center" gap={12}>
        <UserAvatar size={48} />
        <Typography.Text strong ellipsis>{profile.name || '未设置昵称'}</Typography.Text>
      </Flex>
      <Input
        placeholder="昵称"
        maxLength={24}
        value={name}
        onChange={(e) => setName(e.target.value)}
        onBlur={() => name !== profile.name && updateSettings({ profile: { ...profile, name } })}
        onPressEnter={() => updateSettings({ profile: { ...profile, name } })}
      />
      <Flex gap={8}>
        <Upload
          accept="image/png,image/jpeg,image/webp"
          showUploadList={false}
          beforeUpload={async (file) => {
            try {
              updateSettings({ profile: { ...profile, avatar: await toAvatar(file) } })
            } catch {
              message.error('无法读取这张图片')
            }
            return false
          }}
        >
          <Button icon={<Icon icon={Image01Icon} />}>更换头像</Button>
        </Upload>
        {profile.avatar && <Button icon={<Icon icon={Delete02Icon} />} onClick={() => updateSettings({ profile: { ...profile, avatar: null } })} />}
      </Flex>
      <Divider style={{ margin: 0 }} />
      <Typography.Text type="secondary" style={{ fontSize: 'var(--ant-font-size-sm)' }}>头像只保存在本机</Typography.Text>
    </Flex>
  )
}

export function TopBar() {
  return (
    <header className="topbar">
      <Flex align="center" gap={10} className="topbar-brand">
        <BrandMark />
        <Typography.Text strong style={{ fontSize: 'var(--ant-font-size-lg)' }}>素心桌面</Typography.Text>
      </Flex>
      <div className="topbar-search">
        <GlobalSearch />
      </div>
      <Popover content={<ProfileCard />} trigger="click" placement="bottomRight" arrow={false}>
        <Button type="text" shape="circle" className="topbar-avatar" style={{ padding: 0, width: 36, height: 36 }}>
          <UserAvatar />
        </Button>
      </Popover>
    </header>
  )
}
