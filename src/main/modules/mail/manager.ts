import { app, dialog, ipcMain, safeStorage, session } from 'electron'
import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ImapFlow, type MessageStructureObject } from 'imapflow'
import { simpleParser } from 'mailparser'
import nodemailer from 'nodemailer'
import type { MailAccount, MailAccountInput, MailDetail, MailFolder, MailProvider, MailSendInput, MailSummary } from '@shared/ipc-types'
import { broadcast } from '../../windows/common'

interface StoredAccount extends MailAccount {
  secret: string
  encrypted: boolean
}

const PRESETS: Record<Exclude<MailProvider, 'custom'>, { name: string; imapHost: string; imapPort: number; smtpHost: string; smtpPort: number; smtpSecure: boolean }> = {
  qq: { name: 'QQ 邮箱', imapHost: 'imap.qq.com', imapPort: 993, smtpHost: 'smtp.qq.com', smtpPort: 465, smtpSecure: true },
  gmail: { name: 'Gmail', imapHost: 'imap.gmail.com', imapPort: 993, smtpHost: 'smtp.gmail.com', smtpPort: 465, smtpSecure: true },
  outlook: { name: 'Outlook', imapHost: 'outlook.office365.com', imapPort: 993, smtpHost: 'smtp-mail.outlook.com', smtpPort: 587, smtpSecure: false }
}

const SPECIAL_LABELS: Record<string, string> = {
  '\\Inbox': '收件箱',
  '\\Sent': '已发送',
  '\\Drafts': '草稿箱',
  '\\Flagged': '已加星标',
  '\\Trash': '已删除',
  '\\Junk': '垃圾邮件',
  '\\All': '全部邮件',
  '\\Archive': '归档'
}

const file = () => join(app.getPath('userData'), 'mail.json')
let accounts: StoredAccount[] | null = null

function load(): StoredAccount[] {
  if (accounts) return accounts
  try {
    if (existsSync(file())) {
      const raw = JSON.parse(readFileSync(file(), 'utf8'))
      accounts = Array.isArray(raw) ? raw : []
      return accounts
    }
  } catch (err) {
    console.error('[mail] failed to read accounts', err)
  }
  accounts = []
  return accounts
}

function save() {
  writeFileSync(file(), JSON.stringify(load(), null, 2), 'utf8')
}

function toPublic(a: StoredAccount): MailAccount {
  const { secret: _s, encrypted: _e, ...pub } = a
  return pub
}

function encryptSecret(raw: string): { secret: string; encrypted: boolean } {
  if (safeStorage.isEncryptionAvailable()) {
    return { secret: safeStorage.encryptString(raw).toString('base64'), encrypted: true }
  }
  return { secret: raw, encrypted: false }
}

function decryptSecret(a: StoredAccount): string {
  if (!a.encrypted) return a.secret
  return safeStorage.decryptString(Buffer.from(a.secret, 'base64'))
}

function getAccount(id: string): StoredAccount {
  const a = load().find((x) => x.id === id)
  if (!a) throw new Error('邮箱账号不存在')
  return a
}

async function resolveImapProxy(host: string, port: number): Promise<string | undefined> {
  try {
    const res = await session.defaultSession.resolveProxy(`https://${host}:${port}`)
    const first = res.split(';')[0]?.trim()
    if (!first || first === 'DIRECT') return undefined
    const [kind, addr] = first.split(/\s+/)
    if (!addr) return undefined
    if (kind === 'PROXY' || kind === 'HTTPS' || kind === 'HTTP') return `http://${addr}`
    if (kind === 'SOCKS' || kind === 'SOCKS5') return `socks5://${addr}`
    if (kind === 'SOCKS4') return `socks4://${addr}`
  } catch {
    /* ignore */
  }
  return undefined
}

function formatImapError(err: unknown): string {
  const e = err as { responseText?: string; response?: string; message?: string; code?: string }
  const detail = e?.responseText || e?.response || e?.message || String(err)
  if (/AUTHENTICATIONFAILED|Invalid credentials/i.test(detail)) {
    return `认证失败（请确认邮箱地址与应用专用密码/授权码是否正确，且已在邮箱设置中开启 IMAP）：${detail}`
  }
  return detail
}

async function makeClient(a: { imapHost: string; imapPort: number; email: string }, pass: string) {
  const proxy = await resolveImapProxy(a.imapHost, a.imapPort)
  return new ImapFlow({
    host: a.imapHost,
    port: a.imapPort,
    secure: true,
    proxy,
    auth: { user: a.email, pass },
    logger: false,
    connectionTimeout: 15_000,
    greetingTimeout: 10_000
  })
}

async function withImap<T>(accountId: string, fn: (client: ImapFlow) => Promise<T>): Promise<T> {
  const acc = getAccount(accountId)
  const client = await makeClient(acc, decryptSecret(acc))
  try {
    await client.connect()
  } catch (err) {
    throw new Error(formatImapError(err))
  }
  try {
    return await fn(client)
  } finally {
    await client.logout().catch(() => {})
  }
}

function hasAttachmentNode(node?: MessageStructureObject): boolean {
  if (!node) return false
  if (node.disposition === 'attachment' || (node.dispositionParameters?.filename && node.type !== 'text/plain' && node.type !== 'text/html')) return true
  return (node.childNodes ?? []).some((c) => hasAttachmentNode(c))
}

function formatAddr(list?: { name?: string; address?: string }[]): string {
  if (!list?.length) return ''
  return list.map((a) => (a.name ? `${a.name} <${a.address ?? ''}>` : a.address ?? '')).filter(Boolean).join(', ')
}

export function initMail() {
  load()

  ipcMain.handle('mail:accounts', () => load().map(toPublic))

  ipcMain.handle('mail:add', async (_e, input: MailAccountInput) => {
    const provider: MailProvider = ['gmail', 'outlook', 'qq', 'custom'].includes(input.provider) ? input.provider : 'custom'
    const email = String(input.email ?? '').trim()
    const rawPass = String(input.password ?? '')
    const password = provider === 'gmail' || provider === 'qq' ? rawPass.replace(/\s+/g, '') : rawPass
    if (!email || !password) throw new Error('请输入邮箱地址与授权码/密码')

    const preset = provider === 'custom' ? null : PRESETS[provider]
    const imapHost = String(input.imapHost || preset?.imapHost || '').trim()
    const imapPort = Number(input.imapPort || preset?.imapPort || 993)
    const smtpHost = String(input.smtpHost || preset?.smtpHost || '').trim()
    const smtpPort = Number(input.smtpPort || preset?.smtpPort || 465)
    const smtpSecure = input.smtpSecure ?? preset?.smtpSecure ?? smtpPort === 465
    if (!imapHost || !smtpHost) throw new Error('请填写完整的 IMAP / SMTP 服务器地址')

    const testClient = await makeClient({ imapHost, imapPort, email }, password)
    try {
      await testClient.connect()
    } catch (err) {
      throw new Error(formatImapError(err))
    } finally {
      await testClient.logout().catch(() => {})
    }

    const list = load()
    const { secret, encrypted } = encryptSecret(password)
    const item: StoredAccount = {
      id: randomUUID(),
      provider,
      name: String(input.name || preset?.name || email).trim().slice(0, 60),
      email,
      imapHost,
      imapPort,
      smtpHost,
      smtpPort,
      smtpSecure,
      secret,
      encrypted
    }
    list.push(item)
    save()
    const pub = list.map(toPublic)
    broadcast('mail-accounts', pub)
    return pub
  })

  ipcMain.handle('mail:remove', (_e, id: string) => {
    accounts = load().filter((x) => x.id !== id)
    save()
    const pub = accounts.map(toPublic)
    broadcast('mail-accounts', pub)
    return pub
  })

  ipcMain.handle('mail:folders', async (_e, accountId: string): Promise<MailFolder[]> => {
    return withImap(accountId, async (client) => {
      const list = await client.list({ statusQuery: { messages: true, unseen: true } })
      const order = ['\\Inbox', '\\Flagged', '\\Sent', '\\Drafts', '\\All', '\\Archive', '\\Junk', '\\Trash']
      return list
        .filter((f) => !f.flags.has('\\Noselect'))
        .map((f) => ({
          path: f.path,
          name: (f.specialUse && SPECIAL_LABELS[f.specialUse]) || (f.path.toUpperCase() === 'INBOX' ? '收件箱' : f.name),
          specialUse: f.specialUse,
          unread: f.status?.unseen ?? 0,
          total: f.status?.messages ?? 0
        }))
        .sort((a, b) => {
          const ia = a.specialUse ? order.indexOf(a.specialUse) : a.path.toUpperCase() === 'INBOX' ? 0 : 99
          const ib = b.specialUse ? order.indexOf(b.specialUse) : b.path.toUpperCase() === 'INBOX' ? 0 : 99
          return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib)
        })
    })
  })

  ipcMain.handle('mail:messages', async (_e, accountId: string, folder: string, page = 1): Promise<{ items: MailSummary[]; total: number }> => {
    const pageSize = 30
    return withImap(accountId, async (client) => {
      const lock = await client.getMailboxLock(folder)
      try {
        const total = client.mailbox ? client.mailbox.exists : 0
        if (!total) return { items: [], total: 0 }
        const end = Math.max(1, total - (Math.max(1, page) - 1) * pageSize)
        const start = Math.max(1, end - pageSize + 1)
        const items: MailSummary[] = []
        for await (const msg of client.fetch(`${start}:${end}`, { envelope: true, flags: true, bodyStructure: true })) {
          const env = msg.envelope
          items.push({
            uid: msg.uid,
            subject: env?.subject?.trim() || '（无主题）',
            from: formatAddr(env?.from) || '未知发件人',
            date: env?.date ? new Date(env.date).getTime() : Date.now(),
            seen: msg.flags?.has('\\Seen') ?? false,
            flagged: msg.flags?.has('\\Flagged') ?? false,
            hasAttachments: hasAttachmentNode(msg.bodyStructure)
          })
        }
        items.sort((a, b) => b.uid - a.uid)
        return { items, total }
      } finally {
        lock.release()
      }
    })
  })

  ipcMain.handle('mail:message', async (_e, accountId: string, folder: string, uid: number): Promise<MailDetail | null> => {
    return withImap(accountId, async (client) => {
      const lock = await client.getMailboxLock(folder)
      try {
        const msg = await client.fetchOne(String(uid), { source: true, flags: true }, { uid: true })
        if (!msg || !msg.source) return null
        if (!msg.flags?.has('\\Seen')) await client.messageFlagsAdd(String(uid), ['\\Seen'], { uid: true }).catch(() => {})
        const parsed = await simpleParser(msg.source)
        const toText = (v: typeof parsed.to) => (Array.isArray(v) ? v.map((x) => x.text).join(', ') : v?.text ?? '')
        return {
          uid,
          subject: parsed.subject?.trim() || '（无主题）',
          from: toText(parsed.from) || '未知发件人',
          to: toText(parsed.to),
          cc: toText(parsed.cc) || undefined,
          date: parsed.date ? parsed.date.getTime() : Date.now(),
          seen: true,
          flagged: msg.flags?.has('\\Flagged') ?? false,
          hasAttachments: parsed.attachments.length > 0,
          html: typeof parsed.html === 'string' ? parsed.html : undefined,
          text: parsed.text || undefined,
          attachments: parsed.attachments.map((att, index) => ({
            index,
            filename: att.filename || `attachment_${index + 1}`,
            contentType: att.contentType,
            size: att.size
          }))
        }
      } finally {
        lock.release()
      }
    })
  })

  ipcMain.handle('mail:flags', async (_e, accountId: string, folder: string, uid: number, patch: { seen?: boolean; flagged?: boolean }) => {
    await withImap(accountId, async (client) => {
      const lock = await client.getMailboxLock(folder)
      try {
        if (patch.seen === true) await client.messageFlagsAdd(String(uid), ['\\Seen'], { uid: true })
        else if (patch.seen === false) await client.messageFlagsRemove(String(uid), ['\\Seen'], { uid: true })
        if (patch.flagged === true) await client.messageFlagsAdd(String(uid), ['\\Flagged'], { uid: true })
        else if (patch.flagged === false) await client.messageFlagsRemove(String(uid), ['\\Flagged'], { uid: true })
      } finally {
        lock.release()
      }
    })
  })

  ipcMain.handle('mail:delete', async (_e, accountId: string, folder: string, uid: number) => {
    await withImap(accountId, async (client) => {
      const lock = await client.getMailboxLock(folder)
      try {
        await client.messageDelete(String(uid), { uid: true })
      } finally {
        lock.release()
      }
    })
  })

  ipcMain.handle('mail:attachment', async (_e, accountId: string, folder: string, uid: number, index: number) => {
    return withImap(accountId, async (client) => {
      const lock = await client.getMailboxLock(folder)
      try {
        const msg = await client.fetchOne(String(uid), { source: true }, { uid: true })
        if (!msg || !msg.source) return null
        const parsed = await simpleParser(msg.source)
        const att = parsed.attachments[index]
        if (!att) return null
        const { canceled, filePath } = await dialog.showSaveDialog({ title: '保存附件', defaultPath: att.filename || 'attachment' })
        if (canceled || !filePath) return null
        writeFileSync(filePath, att.content)
        return filePath
      } finally {
        lock.release()
      }
    })
  })

  ipcMain.handle('mail:send', async (_e, input: MailSendInput) => {
    const acc = getAccount(input.accountId)
    const transporter = nodemailer.createTransport({
      host: acc.smtpHost,
      port: acc.smtpPort,
      secure: acc.smtpSecure,
      auth: { user: acc.email, pass: decryptSecret(acc) }
    })
    await transporter.sendMail({
      from: acc.name ? `"${acc.name}" <${acc.email}>` : acc.email,
      to: input.to,
      cc: input.cc || undefined,
      subject: input.subject,
      text: input.text
    })
  })
}
