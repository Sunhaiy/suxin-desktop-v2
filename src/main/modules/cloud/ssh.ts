import { app, dialog, ipcMain, webContents } from 'electron'
import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Client, type ClientChannel, type ConnectConfig } from 'ssh2'
import type { SshConnectInput, SshProfile } from '@shared/ipc-types'

interface Session {
  client: Client
  stream: ClientChannel | null
  senderId: number
}

const file = () => join(app.getPath('userData'), 'ssh.json')
let profiles: SshProfile[] | null = null
const sessions = new Map<string, Session>()

function loadProfiles(): SshProfile[] {
  if (profiles) return profiles
  try {
    if (existsSync(file())) {
      const raw = JSON.parse(readFileSync(file(), 'utf8'))
      profiles = Array.isArray(raw) ? raw : []
      return profiles
    }
  } catch (err) {
    console.error('[ssh] failed to read profiles', err)
  }
  profiles = []
  return profiles
}

function saveProfiles() {
  writeFileSync(file(), JSON.stringify(loadProfiles(), null, 2), 'utf8')
}

function emit(senderId: number, channel: 'ssh-data' | 'ssh-status', payload: unknown) {
  const wc = webContents.fromId(senderId)
  if (wc && !wc.isDestroyed()) wc.send(channel, payload)
}

function closeSession(id: string, status: 'closed' | 'error' = 'closed', message?: string) {
  const s = sessions.get(id)
  if (!s) return
  sessions.delete(id)
  try {
    s.stream?.close()
  } catch {
    /* ignore */
  }
  try {
    s.client.end()
  } catch {
    /* ignore */
  }
  emit(s.senderId, 'ssh-status', { id, status, message })
}

function connectSsh(senderId: number, opts: SshConnectInput): Promise<string> {
  const host = String(opts.host ?? '').trim()
  const port = Math.min(65535, Math.max(1, Number(opts.port) || 22))
  const username = String(opts.username ?? '').trim()
  if (!host) throw new Error('请输入服务器地址')
  if (!username) throw new Error('请输入用户名')

  const cfg: ConnectConfig = {
    host,
    port,
    username,
    readyTimeout: 15_000,
    keepaliveInterval: 20_000
  }

  if (opts.authType === 'key') {
    const keyPath = String(opts.privateKeyPath ?? '').trim()
    if (!keyPath || !existsSync(keyPath)) throw new Error('私钥文件不存在')
    cfg.privateKey = readFileSync(keyPath)
    if (opts.passphrase) cfg.passphrase = opts.passphrase
  } else {
    cfg.password = opts.password ?? ''
  }

  const id = randomUUID()
  const client = new Client()
  const session: Session = { client, stream: null, senderId }
  sessions.set(id, session)

  return new Promise((resolve, reject) => {
    let settled = false

    client.on('ready', () => {
      client.shell({ term: 'xterm-256color', cols: opts.cols || 80, rows: opts.rows || 24 }, (err, stream) => {
        if (err) {
          if (!settled) {
            settled = true
            sessions.delete(id)
            client.end()
            reject(err)
          } else {
            closeSession(id, 'error', err.message)
          }
          return
        }
        session.stream = stream
        settled = true
        emit(senderId, 'ssh-status', { id, status: 'connected' })
        resolve(id)

        stream.on('data', (chunk: Buffer) => {
          emit(senderId, 'ssh-data', { id, data: chunk.toString('utf8') })
        })
        stream.stderr?.on('data', (chunk: Buffer) => {
          emit(senderId, 'ssh-data', { id, data: chunk.toString('utf8') })
        })
        stream.on('close', () => closeSession(id, 'closed'))
      })
    })

    client.on('error', (err) => {
      if (!settled) {
        settled = true
        sessions.delete(id)
        reject(err)
      } else {
        closeSession(id, 'error', err.message)
      }
    })

    client.on('close', () => {
      if (sessions.has(id)) closeSession(id, 'closed')
    })

    try {
      client.connect(cfg)
    } catch (err) {
      settled = true
      sessions.delete(id)
      reject(err)
    }
  })
}

export function initSsh() {
  loadProfiles()

  ipcMain.handle('ssh:profiles', () => loadProfiles())
  ipcMain.handle('ssh:save-profile', (_e, input: Omit<SshProfile, 'id'> & { id?: string }) => {
    const list = loadProfiles()
    const item: SshProfile = {
      id: input.id && list.some((x) => x.id === input.id) ? input.id : randomUUID(),
      name: String(input.name || input.host || '服务器').trim().slice(0, 60),
      host: String(input.host || '').trim(),
      port: Math.min(65535, Math.max(1, Number(input.port) || 22)),
      username: String(input.username || 'root').trim(),
      authType: input.authType === 'key' ? 'key' : 'password',
      password: input.password || undefined,
      privateKeyPath: input.privateKeyPath || undefined
    }
    const idx = list.findIndex((x) => x.id === item.id)
    if (idx >= 0) list[idx] = item
    else list.unshift(item)
    saveProfiles()
    return list
  })
  ipcMain.handle('ssh:remove-profile', (_e, id: string) => {
    profiles = loadProfiles().filter((x) => x.id !== id)
    saveProfiles()
    return profiles
  })
  ipcMain.handle('ssh:pick-key', async () => {
    const res = await dialog.showOpenDialog({ title: '选择 SSH 私钥文件', properties: ['openFile'] })
    return res.canceled ? null : res.filePaths[0] ?? null
  })
  ipcMain.handle('ssh:connect', (e, opts: SshConnectInput) => connectSsh(e.sender.id, opts))
  ipcMain.on('ssh:write', (_e, id: string, data: string) => {
    const s = sessions.get(id)
    if (s?.stream && typeof data === 'string') s.stream.write(data)
  })
  ipcMain.on('ssh:resize', (_e, id: string, cols: number, rows: number) => {
    const s = sessions.get(id)
    if (s?.stream && Number.isFinite(cols) && Number.isFinite(rows)) {
      s.stream.setWindow(Math.max(1, Math.round(rows)), Math.max(1, Math.round(cols)), 0, 0)
    }
  })
  ipcMain.on('ssh:disconnect', (_e, id: string) => closeSession(id, 'closed'))
}

export function shutdownSsh() {
  for (const id of [...sessions.keys()]) closeSession(id, 'closed')
}
