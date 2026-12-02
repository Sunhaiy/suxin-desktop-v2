import { Avatar, Card, Empty as AntEmpty, Flex, List, Typography } from 'antd'
import type { IconSvgElement } from '@hugeicons/react'
import type { CSSProperties, ReactNode } from 'react'
import { Icon } from './Icon'

/** Album cover / placeholder: antd Avatar with the first letter as fallback. */
export function Cover({ src, size, text = '', shape = 'square', style }: { src?: string; size: number; text?: string; shape?: 'square' | 'circle'; style?: CSSProperties }) {
  return (
    <Avatar shape={shape} size={size} src={src} style={{ flexShrink: 0, background: src ? undefined : 'var(--ant-color-primary)', ...style }}>
      {text.slice(0, 1)}
    </Avatar>
  )
}

export function PageHeader({ title, sub, children }: { title: string; sub?: ReactNode; children?: ReactNode }) {
  return (
    <Flex align="flex-end" gap={12} style={{ marginBottom: 20 }}>
      <div className="grow">
        <Typography.Title level={3} style={{ margin: 0 }}>{title}</Typography.Title>
        {sub && <Typography.Text type="secondary">{sub}</Typography.Text>}
      </div>
      {children}
    </Flex>
  )
}

export function SectionTitle({ children, extra }: { children: ReactNode; extra?: ReactNode }) {
  return (
    <Flex align="center" gap={8} style={{ margin: '28px 0 12px' }}>
      <Typography.Title level={5} style={{ margin: 0, flex: 1 }}>{children}</Typography.Title>
      {extra}
    </Flex>
  )
}

/** A group of setting rows: antd Card + List. */
export function SettingGroup({ title, children }: { title?: ReactNode; children: ReactNode }) {
  return (
    <>
      {title && <SectionTitle>{title}</SectionTitle>}
      <Card size="small" styles={{ body: { padding: '0 16px' } }}>
        <List>{children}</List>
      </Card>
    </>
  )
}

export function SettingRow({ title, desc, children }: { title: ReactNode; desc?: ReactNode; children?: ReactNode }) {
  return (
    <List.Item extra={<Flex align="center" gap={8}>{children}</Flex>} style={{ minHeight: 56 }}>
      <List.Item.Meta title={title} description={desc} style={{ minWidth: 0 }} />
    </List.Item>
  )
}

/** Clickable action card with an icon avatar. */
export function ActionCard({ icon, title, desc, onClick, danger }: { icon: IconSvgElement; title: ReactNode; desc?: ReactNode; onClick(): void; danger?: boolean }) {
  return (
    <Card hoverable size="small" onClick={onClick}>
      <Card.Meta
        avatar={
          <Avatar
            shape="square"
            size={40}
            icon={<Icon icon={icon} size={20} />}
            style={{ background: danger ? 'var(--ant-color-error-bg)' : 'var(--ant-color-primary-bg)', color: danger ? 'var(--ant-color-error)' : 'var(--ant-color-primary)' }}
          />
        }
        title={title}
        description={desc}
      />
    </Card>
  )
}

export function Kbd({ combo }: { combo: string }) {
  return (
    <span>
      {combo.split('+').map((k) => (
        <Typography.Text key={k} keyboard style={{ fontSize: 'var(--ant-font-size-sm)' }}>
          {k}
        </Typography.Text>
      ))}
    </span>
  )
}

export function Empty({ title, desc, children }: { title: ReactNode; desc?: ReactNode; children?: ReactNode }) {
  return (
    <AntEmpty
      image={AntEmpty.PRESENTED_IMAGE_SIMPLE}
      style={{ padding: '24px 0' }}
      description={
        <>
          <div>{title}</div>
          {desc && <Typography.Text type="secondary" style={{ fontSize: 'var(--ant-font-size-sm)' }}>{desc}</Typography.Text>}
        </>
      }
    >
      {children}
    </AntEmpty>
  )
}
