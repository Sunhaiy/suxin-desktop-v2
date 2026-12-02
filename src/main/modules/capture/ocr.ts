import { app } from 'electron'
import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)

/**
 * Runs Windows built-in WinRT OCR (Windows.Media.Ocr.OcrEngine) on a PNG buffer.
 * Zero external binaries required; supports zh-Hans-CN and en-US installed on Windows 10/11.
 */
export async function ocrImage(png: Uint8Array): Promise<string> {
  if (process.platform !== 'win32') throw new Error('当前仅支持 Windows 系统 OCR')
  const tempFile = join(app.getPath('temp'), `suxin-ocr-${randomUUID()}.png`)
  writeFileSync(tempFile, Buffer.from(png))

  const psScript = `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics, ContentType = WindowsRuntime]
$null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
$null = [Windows.Globalization.Language, Windows.Globalization, ContentType = WindowsRuntime]

$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1'
})[0]

function Await($WinRtTask, $ResultType) {
  $netTask = $asTaskGeneric.MakeGenericMethod($ResultType).Invoke($null, @($WinRtTask))
  $netTask.Wait(-1) | Out-Null
  $netTask.Result
}

$file = Await ([Windows.Storage.StorageFile]::GetFileFromPathAsync($env:SUXIN_OCR_IMG)) ([Windows.Storage.StorageFile])
$stream = Await ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
try {
  $decoder = Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
  $bitmap = Await ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
  $engine = $null
  foreach ($tag in @('zh-Hans-CN', 'zh-CN', 'en-US')) {
    $lang = [Windows.Globalization.Language]::new($tag)
    if ([Windows.Media.Ocr.OcrEngine]::IsLanguageSupported($lang)) {
      $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($lang)
      if ($engine) { break }
    }
  }
  if (-not $engine) {
    $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
  }
  if (-not $engine) {
    throw '系统未安装可用 OCR 语言包'
  }
  $res = Await ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])
  $lines = $res.Lines | ForEach-Object { $_.Text }
  [Console]::Out.Write(($lines -join "\`n"))
} finally {
  $stream.Dispose()
}
`

  try {
    const { stdout } = await execFileAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', psScript], {
      env: { ...process.env, SUXIN_OCR_IMG: tempFile },
      encoding: 'utf8',
      timeout: 20_000,
      windowsHide: true
    })
    return stdout.trim()
  } finally {
    rmSync(tempFile, { force: true })
  }
}

/**
 * Translates text via Google Translate's public endpoint from the main process.
 * Auto-picks target language: CJK text -> English, otherwise -> Simplified Chinese.
 */
export async function translateText(text: string, to?: string): Promise<string> {
  const clean = text.trim()
  if (!clean) return ''
  const hasCjk = /[\u4e00-\u9fff]/.test(clean)
  const target = to || (hasCjk ? 'en' : 'zh-CN')
  const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${encodeURIComponent(target)}&dt=t&q=${encodeURIComponent(clean)}`
  const res = await fetch(url, { signal: AbortSignal.timeout(10_000) })
  if (!res.ok) throw new Error(`翻译请求失败 (${res.status})`)
  const data = (await res.json()) as unknown[]
  const segs = Array.isArray(data?.[0]) ? (data[0] as unknown[][]) : []
  const out = segs.map((s) => (typeof s?.[0] === 'string' ? s[0] : '')).join('')
  return out.trim()
}
