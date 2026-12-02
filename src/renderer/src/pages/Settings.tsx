import { Button, ColorPicker, Flex, InputNumber, Segmented, Select, Slider, Switch } from 'antd'
import { useEffect, useState } from 'react'
import { DEFAULT_APPEARANCE, PRESETS } from '@/app/theme'
import { PageHeader, SettingGroup, SettingRow } from '@/components/common'
import { HotkeyInput } from '@/components/HotkeyInput'
import { BrandMark } from '@/layout/Sidebar'
import { formatBytes } from '@/stores/captures'
import { useSystem } from '@/stores/system'
import type { Appearance, HotkeyAction, ThemeMode } from '@shared/ipc-types'

const hotkeyLabels: Record<HotkeyAction, string> = {
  captureRegion: '区域截图',
  captureFull: '全屏截图',
  toggleRecord: '开始 / 停止录屏',
  showMain: '显示主窗口',
  playPause: '播放 / 暂停',
  nextTrack: '下一首'
}

export function SettingsPage() {
  const { settings, system, updateSettings } = useSystem()
  const [errors, setErrors] = useState<Partial<Record<HotkeyAction, string>>>(() =>
    Object.fromEntries((system?.hotkeyFailures ?? []).map((a) => [a, '已被其他程序占用'])) as Partial<Record<HotkeyAction, string>>
  )
  const [cache, setCache] = useState<number | null>(null)
  useEffect(() => {
    window.suxin.cacheSize().then(setCache)
  }, [])
  if (!settings) return null

  const a = settings.appearance
  const setA = (patch: Partial<Appearance>) => updateSettings({ appearance: { ...a, ...patch } })
  const pick = async (key: 'captureDir' | 'recordDir') => {
    const dir = await window.suxin.pickFolder(settings[key])
    if (dir) updateSettings({ [key]: dir })
  }
  const setHotkey = async (action: HotkeyAction, accel: string) => {
    const clash = (Object.keys(settings.hotkeys) as HotkeyAction[]).find((x) => x !== action && settings.hotkeys[x] === accel)
    if (clash) return setErrors({ ...errors, [action]: `与「${hotkeyLabels[clash]}」冲突` })
    const failures = await updateSettings({ hotkeys: { ...settings.hotkeys, [action]: accel } })
    setErrors({ ...errors, [action]: failures.includes(action) ? '已被其他程序占用' : undefined })
  }

  return (
    <div className="page" style={{ maxWidth: 880 }}>
      <PageHeader title="设置" />

      <SettingGroup title="外观">
        <SettingRow title="主题模式">
          <Segmented<ThemeMode>
            value={settings.theme}
            onChange={(v) => updateSettings({ theme: v })}
            options={[
              { value: 'light', label: '浅色' },
              { value: 'dark', label: '深色' },
              { value: 'system', label: '跟随系统' }
            ]}
          />
        </SettingRow>
        <SettingRow title="主题色" desc={PRESETS.find((p) => p.color === a.colorPrimary)?.name ?? '自定义'}>
          {PRESETS.map((p) => (
            <button
              key={p.color}
              className={`swatch${p.color === a.colorPrimary ? ' active' : ''}`}
              style={{ background: p.color }}
              title={p.name}
              onClick={() => setA({ colorPrimary: p.color })}
            />
          ))}
          <ColorPicker value={a.colorPrimary} disabledAlpha size="small" onChangeComplete={(c) => setA({ colorPrimary: c.toHexString() })} />
        </SettingRow>
        <SettingRow title="圆角">
          <Slider style={{ width: 180 }} min={0} max={16} value={a.borderRadius} onChange={(v) => setA({ borderRadius: v })} />
          <InputNumber size="small" style={{ width: 64 }} min={0} max={16} value={a.borderRadius} onChange={(v) => v != null && setA({ borderRadius: v })} />
        </SettingRow>
        <SettingRow title="图标线条粗细">
          <Slider style={{ width: 180 }} min={1} max={2.5} step={0.25} value={a.iconStroke} onChange={(v) => setA({ iconStroke: v })} />
          <InputNumber size="small" style={{ width: 64 }} min={1} max={2.5} step={0.25} value={a.iconStroke} onChange={(v) => v != null && setA({ iconStroke: v })} />
        </SettingRow>
        <SettingRow title="字号">
          <Slider style={{ width: 180 }} min={12} max={18} value={a.fontSize} onChange={(v) => setA({ fontSize: v })} />
          <InputNumber size="small" style={{ width: 64 }} min={12} max={18} value={a.fontSize} onChange={(v) => v != null && setA({ fontSize: v })} />
        </SettingRow>
        <SettingRow title="字重">
          <Slider style={{ width: 180 }} min={200} max={600} step={50} value={a.fontWeight} onChange={(v) => setA({ fontWeight: v })} />
          <InputNumber size="small" style={{ width: 64 }} min={200} max={600} step={50} value={a.fontWeight} onChange={(v) => v != null && setA({ fontWeight: v })} />
        </SettingRow>
        <SettingRow title="紧凑模式" desc="减小控件高度和间距">
          <Switch checked={a.compact} onChange={(v) => setA({ compact: v })} />
        </SettingRow>
        <SettingRow title="恢复默认外观">
          <Button onClick={() => setA(DEFAULT_APPEARANCE)}>恢复</Button>
        </SettingRow>
      </SettingGroup>

      <SettingGroup title="常规">
        <SettingRow title="开机自动启动" desc="打包安装后生效">
          <Switch checked={settings.launchAtStartup} onChange={(v) => updateSettings({ launchAtStartup: v })} />
        </SettingRow>
        <SettingRow title="关闭窗口时">
          <Select
            style={{ width: 150 }}
            value={settings.closeToTray}
            onChange={(v) => updateSettings({ closeToTray: v })}
            options={[
              { value: true, label: '最小化到托盘' },
              { value: false, label: '退出程序' }
            ]}
          />
        </SettingRow>
      </SettingGroup>

      <SettingGroup title="快捷键">
        {(Object.keys(hotkeyLabels) as HotkeyAction[]).map((k) => (
          <SettingRow key={k} title={hotkeyLabels[k]}>
            <HotkeyInput value={settings.hotkeys[k]} error={errors[k]} onChange={(accel) => setHotkey(k, accel)} />
          </SettingRow>
        ))}
      </SettingGroup>

      <SettingGroup title="存储">
        <SettingRow title="截图保存位置" desc={settings.captureDir}>
          <Button onClick={() => window.suxin.revealPath(settings.captureDir)}>打开</Button>
          <Button onClick={() => pick('captureDir')}>更改</Button>
        </SettingRow>
        <SettingRow title="录屏保存位置" desc={settings.recordDir}>
          <Button onClick={() => window.suxin.revealPath(settings.recordDir)}>打开</Button>
          <Button onClick={() => pick('recordDir')}>更改</Button>
        </SettingRow>
        <SettingRow title="封面缓存" desc={cache == null ? '…' : formatBytes(cache)}>
          <Button disabled={!cache} onClick={() => window.suxin.clearCache().then(() => setCache(0))}>清理</Button>
        </SettingRow>
      </SettingGroup>

      <SettingGroup title="关于">
        <SettingRow title={<Flex align="center" gap={10}><BrandMark size={24} />素心桌面</Flex>} desc={`版本 ${system?.version ?? ''}`} />
      </SettingGroup>
    </div>
  )
}
