import { Button, Typography } from 'antd'
import { useState, type KeyboardEvent } from 'react'
import { Kbd } from './common'

const MODIFIER_CODES = new Set(['ControlLeft', 'ControlRight', 'ShiftLeft', 'ShiftRight', 'AltLeft', 'AltRight', 'MetaLeft', 'MetaRight'])

/** Maps a KeyboardEvent.code to an Electron accelerator key name, or null if unsupported. */
function keyName(code: string): string | null {
  if (/^Key[A-Z]$/.test(code)) return code.slice(3)
  if (/^Digit\d$/.test(code)) return code.slice(5)
  if (/^F([1-9]|1[0-9]|2[0-4])$/.test(code)) return code
  if (/^Numpad\d$/.test(code)) return 'num' + code.slice(6)
  const map: Record<string, string> = {
    ArrowUp: 'Up',
    ArrowDown: 'Down',
    ArrowLeft: 'Left',
    ArrowRight: 'Right',
    Space: 'Space',
    Enter: 'Enter',
    Tab: 'Tab',
    Insert: 'Insert',
    Delete: 'Delete',
    Home: 'Home',
    End: 'End',
    PageUp: 'PageUp',
    PageDown: 'PageDown',
    PrintScreen: 'PrintScreen',
    Minus: '-',
    Equal: '=',
    Comma: ',',
    Period: '.',
    Slash: '/',
    Backquote: '`',
    BracketLeft: '[',
    BracketRight: ']',
    Semicolon: ';',
    Quote: "'"
  }
  return map[code] ?? null
}

export function HotkeyInput({ value, error, onChange }: { value: string; error?: string; onChange(accel: string): void }) {
  const [recording, setRecording] = useState(false)
  const [preview, setPreview] = useState('')

  const onKeyDown = (e: KeyboardEvent) => {
    if (!recording) return
    e.preventDefault()
    if (e.code === 'Escape') {
      setRecording(false)
      return
    }
    const mods = [e.ctrlKey && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift', e.metaKey && 'Super'].filter(Boolean) as string[]
    if (MODIFIER_CODES.has(e.code)) {
      setPreview(mods.join('+') + '+…')
      return
    }
    const key = keyName(e.code)
    // PrintScreen and F-keys may stand alone; everything else needs a modifier.
    if (!key || (!mods.length && !/^(F\d+|PrintScreen)$/.test(key))) return
    setRecording(false)
    setPreview('')
    onChange([...mods, key].join('+'))
  }

  const label = recording ? preview || '请按下组合键…' : value || '未设置'
  return (
    <div className="col" style={{ gap: 2, alignItems: 'flex-end' }}>
      <Button
        style={{ minWidth: 150 }}
        type={recording ? 'primary' : 'default'}
        ghost={recording}
        danger={!!error && !recording}
        onClick={() => setRecording(true)}
        onBlur={() => setRecording(false)}
        onKeyDown={onKeyDown}
      >
        {recording ? label : <Kbd combo={label} />}
      </Button>
      {error && <Typography.Text type="danger" style={{ fontSize: 'var(--ant-font-size-sm)' }}>{error}</Typography.Text>}
    </div>
  )
}
