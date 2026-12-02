import { App, Button, Card, Flex, Input, InputNumber, List, Popconfirm, Segmented, Space, Tag, Typography } from 'antd'
import { Add01Icon, Cancel01Icon, ComputerTerminalIcon, Delete02Icon, Folder01Icon, Plug01Icon } from '@hugeicons/core-free-icons'
import { FitAddon } from '@xterm/addon-fit'
import { Terminal } from '@xterm/xterm'
import '@xterm/xterm/css/xterm.css'
import { useEffect, useRef, useState } from 'react'
import { Empty, PageHeader } from '@/components/common'
import { Icon } from '@/components/Icon'
import { useSystem } from '@/stores/system'
import type { SshAuthType, SshProfile } from '@shared/ipc-types'

type ConnStatus = 'idle' | 'connecting' | 'connected' | 'closed' | 'error'

const STATUS_TAG: Record<ConnStatus, { color: string; text: string }> = {
  idle: { color: 'default', text: '未连接' },
  connecting: { color: 'processing', text: '连接中' },
  connected: { color: 'success', text: '已连接' },
  closed: { color: 'default', text: '已断开' },
  error: { color: 'error', text: '连接异常' }
}

export function CloudPage() {
  const { message } = App.useApp()
  const dark = useSystem((s) => s.system?.shouldUseDarkColors ?? true)
  const [profiles, setProfiles] = useState<SshProfile[]>([])
  const [editingId, setEditingId] = useState<string | undefined>(undefined)
  const [name, setName] = useState('')
  const [host, setHost] = useState('')
  const [port, setPort] = useState(22)
  const [username, setUsername] = useState('root')
  const [authType, setAuthType] = useState<SshAuthType>('password')
  const [password, setPassword] = useState('')
  const [privateKeyPath, setPrivateKeyPath] = useState('')
  const [passphrase, setPassphrase] = useState('')
  const [status, setStatus] = useState<ConnStatus>('idle')

  const sessionRef = useRef<string | null>(null)
  const termHostRef = useRef<HTMLDivElement>(null)
  const termRef = useRef<Terminal | null>(null)
  const fitRef = useRef<FitAddon | null>(null)

  useEffect(() => {
    window.suxin.sshListProfiles().then(setProfiles).catch(() => {})
  }, [])

  useEffect(() => {
    const el = termHostRef.current
    if (!el) return
    const term = new Terminal({
      cursorBlink: true,
      fontSize: 13,
      fontFamily: 'Consolas, "Cascadia Mono", "Noto Sans SC Variable", monospace',
      theme: dark
        ? { background: '#141416', foreground: '#e6e6e6', cursor: '#00f268' }
        : { background: '#fafafa', foreground: '#1f1f1f', cursor: '#1677ff' }
    })
    const fit = new FitAddon()
    term.loadAddon(fit)
    term.open(el)
    fit.fit()
    termRef.current = term
    fitRef.current = fit

    const dataSub = term.onData((data) => {
      if (sessionRef.current) window.suxin.sshWrite(sessionRef.current, data)
    })

    const ro = new ResizeObserver(() => {
      fit.fit()
      if (sessionRef.current) window.suxin.sshResize(sessionRef.current, term.cols, term.rows)
    })
    ro.observe(el)

    const offData = window.suxin.on('ssh-data', ({ id, data }) => {
      if (id === sessionRef.current) term.write(data)
    })
    const offStatus = window.suxin.on('ssh-status', ({ id, status: s, message: msg }) => {
      if (id !== sessionRef.current) return
      if (s === 'connected') setStatus('connected')
      else {
        sessionRef.current = null
        setStatus(s === 'error' ? 'error' : 'closed')
        term.writeln(`\r\n\x1b[90m[${s === 'error' ? `连接断开: ${msg ?? '未知错误'}` : '连接已关闭'}]\x1b[0m`)
      }
    })

    return () => {
      if (sessionRef.current) {
        window.suxin.sshDisconnect(sessionRef.current)
        sessionRef.current = null
      }
      offData()
      offStatus()
      ro.disconnect()
      dataSub.dispose()
      term.dispose()
      termRef.current = null
      fitRef.current = null
    }
  }, [dark])

  const loadProfile = (p: SshProfile) => {
    setEditingId(p.id)
    setName(p.name)
    setHost(p.host)
    setPort(p.port)
    setUsername(p.username)
    setAuthType(p.authType)
    setPassword(p.password ?? '')
    setPrivateKeyPath(p.privateKeyPath ?? '')
    setPassphrase('')
  }

  const resetForm = () => {
    setEditingId(undefined)
    setName('')
    setHost('')
    setPort(22)
    setUsername('root')
    setAuthType('password')
    setPassword('')
    setPrivateKeyPath('')
    setPassphrase('')
  }

  const saveProfile = async () => {
    if (!host.trim()) return message.warning('请填写服务器地址')
    const list = await window.suxin.sshSaveProfile({
      id: editingId,
      name: name.trim() || host.trim(),
      host: host.trim(),
      port,
      username: username.trim() || 'root',
      authType,
      password: authType === 'password' ? password : undefined,
      privateKeyPath: authType === 'key' ? privateKeyPath : undefined
    })
    setProfiles(list)
    message.success('已保存服务器配置')
  }

  const removeProfile = async (id: string) => {
    const list = await window.suxin.sshRemoveProfile(id)
    setProfiles(list)
    if (editingId === id) resetForm()
  }

  const connect = async (override?: SshProfile) => {
    const target = override ?? {
      host: host.trim(),
      port,
      username: username.trim() || 'root',
      authType,
      password,
      privateKeyPath
    }
    if (!target.host) return message.warning('请输入服务器地址')
    if (sessionRef.current) {
      window.suxin.sshDisconnect(sessionRef.current)
      sessionRef.current = null
    }
    fitRef.current?.fit()
    const term = termRef.current
    term?.clear()
    term?.writeln(`\x1b[90m正在连接 ${target.username}@${target.host}:${target.port} ...\x1b[0m`)
    setStatus('connecting')
    try {
      const id = await window.suxin.sshConnect({
        host: target.host,
        port: target.port,
        username: target.username,
        authType: target.authType,
        password: target.password,
        privateKeyPath: target.privateKeyPath,
        passphrase: override ? undefined : passphrase || undefined,
        cols: term?.cols || 80,
        rows: term?.rows || 24
      })
      sessionRef.current = id
      setStatus('connected')
      term?.focus()
    } catch (err) {
      const text = String((err as Error)?.message ?? err).replace(/^.*Error:\s*/, '')
      setStatus('error')
      term?.writeln(`\x1b[31m连接失败: ${text}\x1b[0m`)
      message.error(`SSH 连接失败: ${text}`)
    }
  }

  const disconnect = () => {
    if (!sessionRef.current) return
    window.suxin.sshDisconnect(sessionRef.current)
    sessionRef.current = null
    setStatus('closed')
  }

  const tag = STATUS_TAG[status]

  return (
    <div className="page" style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <PageHeader title="Cloud" sub="SSH 远程终端">
        <Tag color={tag.color} bordered={false} style={{ alignSelf: 'center' }}>{tag.text}</Tag>
        {status === 'connected' || status === 'connecting' ? (
          <Button danger icon={<Icon icon={Cancel01Icon} />} onClick={disconnect}>断开</Button>
        ) : (
          <Button type="primary" icon={<Icon icon={Plug01Icon} />} onClick={() => connect()}>连接</Button>
        )}
      </PageHeader>

      <div style={{ display: 'grid', gridTemplateColumns: '300px 1fr', gap: 16, flex: 1, minHeight: 0 }}>
        <Flex vertical gap={12} style={{ minHeight: 0, overflow: 'auto' }}>
          <Card size="small" title="连接配置" extra={<Button size="small" type="text" icon={<Icon icon={Add01Icon} />} onClick={resetForm}>新建</Button>}>
            <Flex vertical gap={8}>
              <Input placeholder="备注名称（可选）" value={name} onChange={(e) => setName(e.target.value)} />
              <Flex gap={8}>
                <Input className="grow" placeholder="主机 IP / 域名" value={host} onChange={(e) => setHost(e.target.value)} onPressEnter={() => connect()} />
                <InputNumber style={{ width: 84 }} min={1} max={65535} value={port} onChange={(v) => setPort(v ?? 22)} />
              </Flex>
              <Input placeholder="用户名" value={username} onChange={(e) => setUsername(e.target.value)} />
              <Segmented
                block
                value={authType}
                onChange={(v) => setAuthType(v as SshAuthType)}
                options={[
                  { value: 'password', label: '密码' },
                  { value: 'key', label: '私钥' }
                ]}
              />
              {authType === 'password' ? (
                <Input.Password placeholder="密码" value={password} onChange={(e) => setPassword(e.target.value)} onPressEnter={() => connect()} />
              ) : (
                <>
                  <Flex gap={6}>
                    <Input className="grow" placeholder="私钥文件路径" value={privateKeyPath} onChange={(e) => setPrivateKeyPath(e.target.value)} />
                    <Button
                      icon={<Icon icon={Folder01Icon} />}
                      onClick={async () => {
                        const p = await window.suxin.sshPickKey()
                        if (p) setPrivateKeyPath(p)
                      }}
                    />
                  </Flex>
                  <Input.Password placeholder="私钥口令（如无留空）" value={passphrase} onChange={(e) => setPassphrase(e.target.value)} />
                </>
              )}
              <Space style={{ marginTop: 4 }}>
                <Button type="primary" onClick={() => connect()} loading={status === 'connecting'}>连接</Button>
                <Button onClick={saveProfile}>{editingId ? '更新配置' : '保存'}</Button>
              </Space>
            </Flex>
          </Card>

          <Card size="small" title="已保存服务器" style={{ flex: 1, minHeight: 0, overflow: 'auto' }}>
            {profiles.length === 0 ? (
              <Empty title="暂无保存的服务器" />
            ) : (
              <List
                size="small"
                dataSource={profiles}
                renderItem={(p) => (
                  <List.Item
                    style={{ cursor: 'pointer', paddingInline: 4 }}
                    onClick={() => loadProfile(p)}
                    onDoubleClick={() => {
                      loadProfile(p)
                      connect(p)
                    }}
                    actions={[
                      <Popconfirm key="del" title="删除该配置？" onConfirm={() => removeProfile(p.id)}>
                        <Button size="small" type="text" danger icon={<Icon icon={Delete02Icon} />} onClick={(e) => e.stopPropagation()} />
                      </Popconfirm>
                    ]}
                  >
                    <List.Item.Meta
                      avatar={<Icon icon={ComputerTerminalIcon} />}
                      title={<Typography.Text ellipsis>{p.name}</Typography.Text>}
                      description={<Typography.Text type="secondary" ellipsis>{`${p.username}@${p.host}:${p.port}`}</Typography.Text>}
                    />
                  </List.Item>
                )}
              />
            )}
          </Card>
        </Flex>

        <Card
          size="small"
          style={{ display: 'flex', flexDirection: 'column', minHeight: 0 }}
          styles={{ body: { flex: 1, minHeight: 0, padding: 8, display: 'flex', flexDirection: 'column' } }}
        >
          <div ref={termHostRef} style={{ flex: 1, minHeight: 0, width: '100%', borderRadius: 'var(--ant-border-radius-sm)', overflow: 'hidden' }} />
        </Card>
      </div>
    </div>
  )
}
