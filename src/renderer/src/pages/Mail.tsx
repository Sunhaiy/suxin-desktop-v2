import { Alert, App, Badge, Button, Card, Divider, Flex, Input, InputNumber, List, Modal, Popconfirm, Segmented, Space, Spin, Switch, Tag, Tooltip, Typography } from 'antd'
import {
  Add01Icon,
  Attachment01Icon,
  Delete02Icon,
  InboxIcon,
  Mail01Icon,
  MailSend01Icon,
  RefreshIcon,
  Search01Icon,
  StarIcon
} from '@hugeicons/core-free-icons'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Empty, PageHeader } from '@/components/common'
import { Icon } from '@/components/Icon'
import { formatBytes } from '@/stores/captures'
import type { MailAccount, MailDetail, MailFolder, MailProvider, MailSummary } from '@shared/ipc-types'

const PROVIDER_META: Record<MailProvider, { label: string; color: string; hint: string }> = {
  qq: { label: 'QQ 邮箱', color: 'blue', hint: '请填写 QQ 邮箱地址，并在“设置 → 账号 → POP3/IMAP”中生成 16 位授权码作为密码。' },
  gmail: { label: 'Gmail', color: 'red', hint: '请先在 Google 账号开启两步验证，然后生成“应用专用密码”填入此处（imap.gmail.com）。' },
  outlook: { label: 'Outlook', color: 'cyan', hint: '使用 outlook.office365.com。注意：微软已停用基础密码登录，若提示认证失败请使用支持应用密码的账号或后续 OAuth2 登录。' },
  custom: { label: '自定义', color: 'default', hint: '手动填写 IMAP 与 SMTP 服务器主机和端口。' }
}

function formatMailTime(ts: number): string {
  const d = new Date(ts)
  const now = new Date()
  if (d.toDateString() === now.toDateString()) {
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  }
  return `${d.getMonth() + 1}/${d.getDate()}`
}

export function MailPage() {
  const { message } = App.useApp()
  const [accounts, setAccounts] = useState<MailAccount[]>([])
  const [accountId, setAccountId] = useState<string | null>(null)
  const [folders, setFolders] = useState<MailFolder[]>([])
  const [folder, setFolder] = useState<string>('INBOX')
  const [messages, setMessages] = useState<MailSummary[]>([])
  const [total, setTotal] = useState(0)
  const [selectedUid, setSelectedUid] = useState<number | null>(null)
  const [detail, setDetail] = useState<MailDetail | null>(null)

  const [loadingFolders, setLoadingFolders] = useState(false)
  const [loadingList, setLoadingList] = useState(false)
  const [loadingDetail, setLoadingDetail] = useState(false)
  const [query, setQuery] = useState('')
  const [unreadOnly, setUnreadOnly] = useState(false)

  // Add account modal
  const [addOpen, setAddOpen] = useState(false)
  const [adding, setAdding] = useState(false)
  const [provider, setProvider] = useState<MailProvider>('qq')
  const [accName, setAccName] = useState('')
  const [accEmail, setAccEmail] = useState('')
  const [accPass, setAccPass] = useState('')
  const [imapHost, setImapHost] = useState('')
  const [imapPort, setImapPort] = useState(993)
  const [smtpHost, setSmtpHost] = useState('')
  const [smtpPort, setSmtpPort] = useState(465)
  const [smtpSecure, setSmtpSecure] = useState(true)

  // Compose modal
  const [composeOpen, setComposeOpen] = useState(false)
  const [sending, setSending] = useState(false)
  const [to, setTo] = useState('')
  const [cc, setCc] = useState('')
  const [subject, setSubject] = useState('')
  const [body, setBody] = useState('')

  useEffect(() => {
    window.suxin.mailListAccounts().then((list) => {
      setAccounts(list)
      if (list[0]) setAccountId((cur) => cur ?? list[0].id)
    })
    return window.suxin.on('mail-accounts', (list) => {
      setAccounts(list)
      setAccountId((cur) => (cur && list.some((a) => a.id === cur) ? cur : list[0]?.id ?? null))
    })
  }, [])

  const loadFolders = useCallback(async (id: string) => {
    setLoadingFolders(true)
    try {
      const list = await window.suxin.mailListFolders(id)
      setFolders(list)
      const inbox = list.find((f) => f.specialUse === '\\Inbox' || f.path.toUpperCase() === 'INBOX') ?? list[0]
      if (inbox) setFolder(inbox.path)
    } catch (err) {
      message.error(`读取文件夹失败: ${String((err as Error)?.message ?? err).replace(/^.*Error:\s*/, '')}`)
    } finally {
      setLoadingFolders(false)
    }
  }, [message])

  const loadMessages = useCallback(async (id: string, f: string) => {
    setLoadingList(true)
    setSelectedUid(null)
    setDetail(null)
    try {
      const res = await window.suxin.mailListMessages(id, f, 1)
      setMessages(res.items)
      setTotal(res.total)
    } catch (err) {
      message.error(`拉取邮件失败: ${String((err as Error)?.message ?? err).replace(/^.*Error:\s*/, '')}`)
    } finally {
      setLoadingList(false)
    }
  }, [message])

  useEffect(() => {
    if (!accountId) {
      setFolders([])
      setMessages([])
      setDetail(null)
      return
    }
    void loadFolders(accountId)
  }, [accountId, loadFolders])

  useEffect(() => {
    if (!accountId || !folder) return
    void loadMessages(accountId, folder)
  }, [accountId, folder, loadMessages])

  const openMessage = async (uid: number) => {
    if (!accountId) return
    setSelectedUid(uid)
    setLoadingDetail(true)
    try {
      const d = await window.suxin.mailGetMessage(accountId, folder, uid)
      setDetail(d)
      setMessages((list) => list.map((m) => (m.uid === uid ? { ...m, seen: true } : m)))
    } catch (err) {
      message.error(`读取邮件正文失败: ${String((err as Error)?.message ?? err).replace(/^.*Error:\s*/, '')}`)
    } finally {
      setLoadingDetail(false)
    }
  }

  const toggleFlag = async (m: MailSummary) => {
    if (!accountId) return
    const next = !m.flagged
    setMessages((list) => list.map((x) => (x.uid === m.uid ? { ...x, flagged: next } : x)))
    if (detail?.uid === m.uid) setDetail({ ...detail, flagged: next })
    await window.suxin.mailSetFlags(accountId, folder, m.uid, { flagged: next }).catch(() => {})
  }

  const deleteMail = async (uid: number) => {
    if (!accountId) return
    await window.suxin.mailDeleteMessage(accountId, folder, uid)
    setMessages((list) => list.filter((m) => m.uid !== uid))
    if (selectedUid === uid) {
      setSelectedUid(null)
      setDetail(null)
    }
    message.success('已删除')
  }

  const handleAddAccount = async () => {
    setAdding(true)
    try {
      const list = await window.suxin.mailAddAccount({
        provider,
        name: accName.trim() || undefined,
        email: accEmail.trim(),
        password: accPass,
        ...(provider === 'custom' ? { imapHost, imapPort, smtpHost, smtpPort, smtpSecure } : {})
      })
      setAccounts(list)
      setAccountId(list[list.length - 1]?.id ?? null)
      setAddOpen(false)
      setAccName('')
      setAccEmail('')
      setAccPass('')
      message.success('邮箱连接成功并已保存')
    } catch (err) {
      message.error(`连接失败: ${String((err as Error)?.message ?? err).replace(/^.*Error:\s*/, '')}`)
    } finally {
      setAdding(false)
    }
  }

  const openCompose = (opts?: { to?: string; subject?: string; text?: string }) => {
    setTo(opts?.to ?? '')
    setCc('')
    setSubject(opts?.subject ?? '')
    setBody(opts?.text ?? '')
    setComposeOpen(true)
  }

  const handleSend = async () => {
    if (!accountId) return
    if (!to.trim() || !subject.trim()) return message.warning('请填写收件人和主题')
    setSending(true)
    try {
      await window.suxin.mailSend({ accountId, to: to.trim(), cc: cc.trim() || undefined, subject: subject.trim(), text: body })
      setComposeOpen(false)
      message.success('邮件已发送')
    } catch (err) {
      message.error(`发送失败: ${String((err as Error)?.message ?? err).replace(/^.*Error:\s*/, '')}`)
    } finally {
      setSending(false)
    }
  }

  const filtered = useMemo(() => {
    const k = query.trim().toLowerCase()
    return messages.filter((m) => (!unreadOnly || !m.seen) && (!k || m.subject.toLowerCase().includes(k) || m.from.toLowerCase().includes(k)))
  }, [messages, query, unreadOnly])

  const activeAccount = accounts.find((a) => a.id === accountId)

  return (
    <div className="page" style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <PageHeader title="邮件" sub={activeAccount ? `${activeAccount.email} · 共 ${total} 封` : '统一管理 Gmail / Outlook / QQ 邮箱'}>
        {accountId && (
          <>
            <Button icon={<Icon icon={RefreshIcon} />} onClick={() => loadMessages(accountId, folder)} loading={loadingList}>刷新</Button>
            <Button type="primary" icon={<Icon icon={MailSend01Icon} />} onClick={() => openCompose()}>写邮件</Button>
          </>
        )}
        <Button icon={<Icon icon={Add01Icon} />} onClick={() => setAddOpen(true)}>添加邮箱</Button>
      </PageHeader>

      {accounts.length === 0 ? (
        <Card style={{ flex: 1, display: 'grid', placeItems: 'center' }}>
          <Empty title="尚未添加邮箱" desc="支持 Gmail、Outlook 与 QQ 邮箱，凭据经系统加密保存">
            <Space>
              {(['qq', 'gmail', 'outlook'] as MailProvider[]).map((p) => (
                <Button
                  key={p}
                  type={p === 'qq' ? 'primary' : 'default'}
                  onClick={() => {
                    setProvider(p)
                    setAddOpen(true)
                  }}
                >
                  添加 {PROVIDER_META[p].label}
                </Button>
              ))}
            </Space>
          </Empty>
        </Card>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: '220px 320px 1fr', gap: 12, flex: 1, minHeight: 0 }}>
          {/* Left: Accounts + Folders */}
          <Card size="small" style={{ overflow: 'auto', minHeight: 0 }} styles={{ body: { padding: 8 } }}>
            <Typography.Text type="secondary" style={{ fontSize: 12, padding: '4px 8px', display: 'block' }}>邮箱账号</Typography.Text>
            <List
              size="small"
              dataSource={accounts}
              renderItem={(a) => (
                <List.Item
                  style={{
                    cursor: 'pointer',
                    padding: '6px 8px',
                    borderRadius: 'var(--ant-border-radius-sm)',
                    background: a.id === accountId ? 'var(--ant-color-primary-bg)' : undefined
                  }}
                  onClick={() => setAccountId(a.id)}
                  actions={[
                    <Popconfirm key="del" title="移除该邮箱账号？" onConfirm={() => window.suxin.mailRemoveAccount(a.id)}>
                      <Button size="small" type="text" danger icon={<Icon icon={Delete02Icon} />} onClick={(e) => e.stopPropagation()} />
                    </Popconfirm>
                  ]}
                >
                  <List.Item.Meta
                    title={
                      <Flex align="center" gap={6}>
                        <Tag color={PROVIDER_META[a.provider].color} bordered={false} style={{ margin: 0, fontSize: 11 }}>{PROVIDER_META[a.provider].label}</Tag>
                      </Flex>
                    }
                    description={<Typography.Text ellipsis style={{ fontSize: 12 }}>{a.email}</Typography.Text>}
                  />
                </List.Item>
              )}
            />
            <Divider style={{ margin: '8px 0' }} />
            <Typography.Text type="secondary" style={{ fontSize: 12, padding: '4px 8px', display: 'block' }}>文件夹</Typography.Text>
            {loadingFolders ? (
              <div style={{ padding: 20, textAlign: 'center' }}><Spin size="small" /></div>
            ) : (
              <List
                size="small"
                dataSource={folders}
                renderItem={(f) => (
                  <List.Item
                    style={{
                      cursor: 'pointer',
                      padding: '6px 8px',
                      borderRadius: 'var(--ant-border-radius-sm)',
                      background: f.path === folder ? 'var(--ant-color-fill-secondary)' : undefined
                    }}
                    onClick={() => setFolder(f.path)}
                  >
                    <Flex align="center" justify="space-between" style={{ width: '100%' }}>
                      <Flex align="center" gap={6} className="grow">
                        <Icon icon={InboxIcon} size={15} />
                        <Typography.Text ellipsis>{f.name}</Typography.Text>
                      </Flex>
                      {f.unread > 0 && <Badge count={f.unread} size="small" />}
                    </Flex>
                  </List.Item>
                )}
              />
            )}
          </Card>

          {/* Middle: Message list */}
          <Card size="small" style={{ display: 'flex', flexDirection: 'column', minHeight: 0 }} styles={{ body: { display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0, padding: 8, gap: 8 } }}>
            <Flex gap={6} align="center">
              <Input
                allowClear
                size="small"
                prefix={<Icon icon={Search01Icon} className="muted" />}
                placeholder="搜索主题 / 发件人"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              <Tooltip title="仅看未读">
                <Switch size="small" checked={unreadOnly} onChange={setUnreadOnly} />
              </Tooltip>
            </Flex>
            <div style={{ flex: 1, overflow: 'auto', minHeight: 0 }}>
              {loadingList ? (
                <div style={{ padding: 40, textAlign: 'center' }}><Spin /></div>
              ) : filtered.length === 0 ? (
                <Empty title="暂无邮件" />
              ) : (
                <List
                  size="small"
                  dataSource={filtered}
                  renderItem={(m) => (
                    <List.Item
                      style={{
                        cursor: 'pointer',
                        padding: '8px 10px',
                        borderRadius: 'var(--ant-border-radius-sm)',
                        background: m.uid === selectedUid ? 'var(--ant-color-primary-bg)' : undefined
                      }}
                      onClick={() => openMessage(m.uid)}
                    >
                      <div style={{ width: '100%' }}>
                        <Flex align="center" justify="space-between" gap={6}>
                          <Flex align="center" gap={6} className="grow">
                            {!m.seen && <Badge status="processing" />}
                            <Typography.Text strong={!m.seen} ellipsis>{m.from}</Typography.Text>
                          </Flex>
                          <Flex align="center" gap={4}>
                            {m.hasAttachments && <Icon icon={Attachment01Icon} size={13} className="muted" />}
                            <Typography.Text type="secondary" style={{ fontSize: 11 }}>{formatMailTime(m.date)}</Typography.Text>
                          </Flex>
                        </Flex>
                        <Flex align="center" justify="space-between" gap={6} style={{ marginTop: 2 }}>
                          <Typography.Text ellipsis type={m.seen ? 'secondary' : undefined} style={{ fontSize: 13 }}>{m.subject}</Typography.Text>
                          <Button
                            size="small"
                            type="text"
                            icon={<Icon icon={StarIcon} className={m.flagged ? 'on' : 'muted'} size={14} />}
                            onClick={(e) => {
                              e.stopPropagation()
                              void toggleFlag(m)
                            }}
                          />
                        </Flex>
                      </div>
                    </List.Item>
                  )}
                />
              )}
            </div>
          </Card>

          {/* Right: Detail reader */}
          <Card size="small" style={{ display: 'flex', flexDirection: 'column', minHeight: 0 }} styles={{ body: { display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0, padding: 16, gap: 12 } }}>
            {loadingDetail ? (
              <div style={{ flex: 1, display: 'grid', placeItems: 'center' }}><Spin /></div>
            ) : !detail ? (
              <div style={{ flex: 1, display: 'grid', placeItems: 'center' }}>
                <Empty title="选择一封邮件查看内容" />
              </div>
            ) : (
              <>
                <Flex justify="space-between" align="flex-start" gap={12}>
                  <div className="grow">
                    <Typography.Title level={5} style={{ margin: 0 }}>{detail.subject}</Typography.Title>
                    <Typography.Text type="secondary" style={{ fontSize: 12, display: 'block', marginTop: 4 }}>
                      发件人：{detail.from} · {new Date(detail.date).toLocaleString()}
                    </Typography.Text>
                    {detail.to && (
                      <Typography.Text type="secondary" style={{ fontSize: 12, display: 'block' }}>
                        收件人：{detail.to}
                      </Typography.Text>
                    )}
                  </div>
                  <Space size={4}>
                    <Button
                      size="small"
                      onClick={() => openCompose({ to: detail.from, subject: detail.subject.startsWith('Re:') ? detail.subject : `Re: ${detail.subject}`, text: `\n\n--- 原邮件 ---\n${detail.text ?? ''}` })}
                    >
                      回复
                    </Button>
                    <Popconfirm title="彻底删除该邮件？" onConfirm={() => deleteMail(detail.uid)}>
                      <Button size="small" danger icon={<Icon icon={Delete02Icon} />} />
                    </Popconfirm>
                  </Space>
                </Flex>

                {detail.attachments.length > 0 && (
                  <Flex gap={6} wrap>
                    {detail.attachments.map((att) => (
                      <Button
                        key={att.index}
                        size="small"
                        icon={<Icon icon={Attachment01Icon} size={14} />}
                        onClick={async () => {
                          const saved = await window.suxin.mailSaveAttachment(accountId!, folder, detail.uid, att.index)
                          if (saved) message.success(`已保存至 ${saved}`)
                        }}
                      >
                        {att.filename} ({formatBytes(att.size)})
                      </Button>
                    ))}
                  </Flex>
                )}

                <div style={{ flex: 1, minHeight: 0, border: '1px solid var(--ant-color-border)', borderRadius: 'var(--ant-border-radius)', overflow: 'hidden', background: '#fff' }}>
                  {detail.html ? (
                    <iframe
                      title={detail.subject}
                      sandbox="allow-popups"
                      srcDoc={`<base target="_blank"><style>body{margin:16px;font-family:-apple-system,"Segoe UI","Microsoft YaHei UI",sans-serif;font-size:14px;line-height:1.6;color:#1f1f1f;word-break:break-word;}img{max-width:100%;height:auto;}</style>${detail.html}`}
                      style={{ width: '100%', height: '100%', border: 'none' }}
                    />
                  ) : (
                    <pre style={{ margin: 0, padding: 16, height: '100%', overflow: 'auto', whiteSpace: 'pre-wrap', fontFamily: 'inherit', color: '#1f1f1f' }}>
                      {detail.text || '（空内容）'}
                    </pre>
                  )}
                </div>
              </>
            )}
          </Card>
        </div>
      )}

      {/* Add account modal */}
      <Modal title="添加邮箱账号" open={addOpen} onCancel={() => setAddOpen(false)} onOk={handleAddAccount} okText="验证并添加" confirmLoading={adding} destroyOnHidden>
        <Flex vertical gap={12} style={{ marginTop: 8 }}>
          <Segmented
            block
            value={provider}
            onChange={(v) => setProvider(v as MailProvider)}
            options={[
              { value: 'qq', label: 'QQ 邮箱' },
              { value: 'gmail', label: 'Gmail' },
              { value: 'outlook', label: 'Outlook' },
              { value: 'custom', label: '自定义' }
            ]}
          />
          <Alert type="info" showIcon title={PROVIDER_META[provider].hint} />
          <Input placeholder="显示名称（可选）" value={accName} onChange={(e) => setAccName(e.target.value)} />
          <Input placeholder="邮箱地址" value={accEmail} onChange={(e) => setAccEmail(e.target.value)} />
          <Input.Password placeholder="授权码 / 应用专用密码" value={accPass} onChange={(e) => setAccPass(e.target.value)} />
          {provider === 'custom' && (
            <>
              <Flex gap={8}>
                <Input className="grow" placeholder="IMAP 服务器 (如 imap.example.com)" value={imapHost} onChange={(e) => setImapHost(e.target.value)} />
                <InputNumber style={{ width: 90 }} value={imapPort} onChange={(v) => setImapPort(v ?? 993)} />
              </Flex>
              <Flex gap={8} align="center">
                <Input className="grow" placeholder="SMTP 服务器 (如 smtp.example.com)" value={smtpHost} onChange={(e) => setSmtpHost(e.target.value)} />
                <InputNumber style={{ width: 90 }} value={smtpPort} onChange={(v) => setSmtpPort(v ?? 465)} />
                <Switch checked={smtpSecure} onChange={setSmtpSecure} checkedChildren="SSL" unCheckedChildren="TLS" />
              </Flex>
            </>
          )}
        </Flex>
      </Modal>

      {/* Compose modal */}
      <Modal title="发送邮件" open={composeOpen} onCancel={() => setComposeOpen(false)} onOk={handleSend} okText="发送" confirmLoading={sending} width={600} destroyOnHidden>
        <Flex vertical gap={10} style={{ marginTop: 8 }}>
          <Input placeholder="收件人邮箱" value={to} onChange={(e) => setTo(e.target.value)} />
          <Input placeholder="抄送（可选）" value={cc} onChange={(e) => setCc(e.target.value)} />
          <Input placeholder="主题" value={subject} onChange={(e) => setSubject(e.target.value)} />
          <Input.TextArea rows={10} placeholder="正文内容…" value={body} onChange={(e) => setBody(e.target.value)} />
        </Flex>
      </Modal>
    </div>
  )
}
