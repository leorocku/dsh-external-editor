import { execFile, spawn } from 'node:child_process'
import { access, constants, stat } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'

export type EditorId = 'cudatext' | 'sublime'

export interface EditorDescriptor {
  readonly id: EditorId
  readonly name: string
}

/** 一次外部编辑窗口。closed 在窗口结束后 resolve：true 正常关闭，false 异常退出。 */
export interface EditorWindow {
  readonly closed: Promise<boolean>
}

/** 启动前检查的产物；对调用方不透明，只暴露 launch。 */
export interface EditorLauncher {
  launch(draft: string): Promise<EditorWindow>
}

export interface EditorAdapter extends EditorDescriptor {
  /** 启动前检查：定位并校验本编辑器的可执行文件，成功返回本轮启动器。 */
  prepare(cwd: string): Promise<EditorLauncher>
}

export class EditorError extends Error {
  constructor(message: string, readonly unbound?: Promise<boolean>) { super(message) }
}

export function bad(message: string): never { throw new EditorError(message) }
export const localDrive = (path: unknown): path is string => typeof path === 'string' && /^[A-Za-z]:[\\/]/.test(path)

export function editorEnv() {
  return Object.fromEntries(Object.entries(process.env).filter(([k]) => /^(systemroot|windir|comspec|temp|tmp|userprofile|homedrive|homepath|appdata|localappdata|programfiles(?:\(x86\))?|commonprogramfiles|path|username|lang)$/i.test(k)))
}

const systemRoot = () => join(process.env.SystemRoot || 'C:\\Windows', 'System32')
const powershellPath = () => join(systemRoot(), 'WindowsPowerShell', 'v1.0', 'powershell.exe')

// Static scripts only. Never interpolate a user path or conversation title into PowerShell.
function powershell(script: string, fields: Record<string, string> = {}) {
  return new Promise<string | null>(resolve => {
    execFile(powershellPath(), ['-NoProfile', '-NonInteractive', '-Command', script],
      { cwd: systemRoot(), windowsHide: true, timeout: 15000, env: { ...editorEnv(), ...fields } },
      (error, stdout) => resolve(error ? null : stdout.trim()))
  })
}

function spawnPowershell(script: string, fields: Record<string, string>) {
  return spawn(powershellPath(), ['-NoProfile', '-NonInteractive', '-Command', script], {
    cwd: systemRoot(), windowsHide: true, env: { ...editorEnv(), ...fields }, shell: false, stdio: ['ignore', 'pipe', 'ignore'],
  })
}

async function registeredCandidates(script: string) {
  const registered = await powershell(script)
  return registered ? registered.split(/\r?\n/).map(line => line.trim().replace(/^"|"$/g, '')).filter(Boolean) : []
}

function uniquePaths(list: string[]) {
  const seen = new Set<string>()
  return list.filter(exe => {
    const key = exe.toLowerCase()
    if (!exe || seen.has(key)) return false
    seen.add(key)
    return true
  })
}

interface ExecutableSource {
  readonly name: string
  readonly filename: string
  readonly findCandidates: () => Promise<string[]>
  readonly notFound: string
}

function createExecutableResolver(source: ExecutableSource) {
  let foundExe: string | undefined
  let finding: Promise<string> | undefined

  const usable = async (exe: string) => localDrive(exe)
    && basename(exe).toLowerCase() === source.filename.toLowerCase()
    && (await stat(exe).catch(() => null))?.isFile() === true
    && await access(exe, constants.R_OK).then(() => true, () => false)

  async function find() {
    for (const exe of await source.findCandidates()) {
      if (await usable(exe)) return exe
    }
    bad(source.notFound)
  }

  function findOnce(): Promise<string> {
    finding ??= find().then(exe => {
      foundExe = exe
      return exe
    }).finally(() => { finding = undefined })
    return finding
  }

  async function auto(): Promise<string> {
    while (foundExe) {
      const cached = foundExe
      if (await usable(cached)) return cached
      if (foundExe === cached) foundExe = undefined
    }
    return findOnce()
  }

  return async (configured: string | undefined): Promise<string> => {
    if (configured) {
      if (!localDrive(configured) || !/\.exe$/i.test(configured)) bad(`请将 ${source.name} 的可执行文件设为本机 .exe 的绝对路径，不要填写命令行。`)
      if (!(await stat(configured).catch(() => null))?.isFile()) bad(`未找到可用的 ${source.name} 程序文件；请安装 ${source.name} 或修正插件中的 ${source.name} 路径。`)
      await access(configured, constants.R_OK).catch(() => bad(`无法读取 ${source.name} 程序；请检查 ${source.name} 的文件权限。`))
      if (basename(configured).toLowerCase() !== source.filename.toLowerCase()) bad(`请将 ${source.name} 的可执行文件指向 ${source.filename}。`)
      return configured
    }
    return auto()
  }
}

// 静态脚本：从安装器写入的注册表项里收集 cudatext.exe 候选路径，每行一个。
const CUDA_REGISTRY_SCRIPT = String.raw`
$out = New-Object System.Collections.Generic.List[string]
foreach ($k in @(
  'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\cudatext.exe',
  'HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\App Paths\cudatext.exe',
  'HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\cudatext.exe'
)) {
  try {
    $v = (Get-ItemProperty -LiteralPath $k -ErrorAction Stop).'(default)'
    if ($v) { $out.Add(([string]$v).Trim('"')) }
  } catch {}
}
Get-ItemProperty -Path @(
  'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*',
  'HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*',
  'HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*'
) -ErrorAction SilentlyContinue | Where-Object {
  $_.DisplayName -match 'CudaText' -or $_.InstallLocation -match 'cudatext' -or $_.DisplayIcon -match 'cudatext'
} | ForEach-Object {
  if ($_.InstallLocation) { $out.Add((Join-Path $_.InstallLocation 'cudatext.exe')) }
  if ($_.DisplayIcon) { $out.Add((($_.DisplayIcon -replace ',\s*-?\d+\s*$', '') -replace '^"|"$', '')) }
}
$out | Select-Object -Unique
`

async function cudatextCandidates() {
  const list = [...await registeredCandidates(CUDA_REGISTRY_SCRIPT)]
  for (const dir of (process.env.PATH || '').split(';')) if (dir.trim()) list.push(join(dir.trim().replace(/^"|"$/g, ''), 'cudatext.exe'))
  for (const base of [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, 'Programs'), process.env.USERPROFILE && join(process.env.USERPROFILE, 'Programs')]) {
    if (base) list.push(join(base, 'cudatext', 'cudatext.exe'))
  }
  return uniquePaths(list)
}

// 静态脚本：从 Sublime Text 安装器写入的注册表项里收集 sublime_text.exe 候选路径，每行一个。
const SUBLIME_REGISTRY_SCRIPT = String.raw`
$out = New-Object System.Collections.Generic.List[string]
foreach ($k in @(
  'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\sublime_text.exe',
  'HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\App Paths\sublime_text.exe',
  'HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\sublime_text.exe'
)) {
  try {
    $v = (Get-ItemProperty -LiteralPath $k -ErrorAction Stop).'(default)'
    if ($v) { $out.Add(([string]$v).Trim('"')) }
  } catch {}
}
Get-ItemProperty -Path @(
  'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*',
  'HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*',
  'HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*'
) -ErrorAction SilentlyContinue | Where-Object {
  $_.DisplayName -match 'Sublime' -or $_.InstallLocation -match 'sublime' -or $_.DisplayIcon -match 'sublime'
} | ForEach-Object {
  if ($_.InstallLocation) { $out.Add((Join-Path $_.InstallLocation 'sublime_text.exe')) }
  if ($_.DisplayIcon) { $out.Add((($_.DisplayIcon -replace ',\s*-?\d+\s*$', '') -replace '^"|"$', '')) }
}
$out | Select-Object -Unique
`

async function sublimeCandidates() {
  const list = [...await registeredCandidates(SUBLIME_REGISTRY_SCRIPT)]
  for (const dir of (process.env.PATH || '').split(';')) if (dir.trim()) list.push(join(dir.trim().replace(/^"|"$/g, ''), 'sublime_text.exe'))
  for (const base of [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, 'Programs'), process.env.USERPROFILE && join(process.env.USERPROFILE, 'Programs')]) {
    if (!base) continue
    list.push(join(base, 'Sublime Text', 'sublime_text.exe'))
    list.push(join(base, 'Sublime Text 3', 'sublime_text.exe'))
    list.push(join(base, 'Sublime Text 4', 'sublime_text.exe'))
  }
  return uniquePaths(list)
}

async function launchCudaText(exe: string, cwd: string, draft: string): Promise<EditorWindow> {
  const child = spawn(exe, ['-n', '-nsl', '-nss', '-nh', draft], { cwd, env: editorEnv(), shell: false, stdio: 'ignore' })
  const closed = new Promise<boolean>(resolve => {
    child.once('error', () => resolve(false))
    child.once('close', code => resolve(code === 0))
  })
  // The verified -n binary owns its own window. A launcher exiting before binding is not a close receipt.
  if (!child.pid) {
    throw new EditorError(`无法确认 CudaText 独立窗口；请检查权限，关闭本轮残留窗口后再试。草稿位于系统临时目录的 ${basename(dirname(draft))}。`, closed)
  }
  const bound = await powershell(`
    $p = Get-Process -Id ([int]$env:EDITOR_PID) -ErrorAction Stop
    while (!$p.HasExited) {
      $p.Refresh()
      if ($p.MainWindowHandle -ne 0 -and $p.MainWindowTitle.Contains($env:EDITOR_DRAFT)) { 'OK'; break }
      Start-Sleep -Milliseconds 60
    }
  `, { EDITOR_PID: String(child.pid), EDITOR_DRAFT: basename(draft) }).then(out => out === 'OK')
  if (!bound) {
    throw new EditorError(`无法确认 CudaText 独立窗口；请检查权限，关闭本轮残留窗口后再试。草稿位于系统临时目录的 ${basename(dirname(draft))}。`, closed)
  }
  return { closed }
}

// 静态脚本：等待标题包含本轮草稿的 Sublime Text 窗口出现并绑定，再轮询该窗口句柄直到销毁。
// Sublime Text 关闭窗口后进程仍可能存活，所以不能等启动器进程退出，要按窗口判关闭。
const SUBLIME_WATCH_SCRIPT = String.raw`
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Text;

public static class DshWindowProbe {
  public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumWindowsProc cb, IntPtr lParam);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr hWnd, StringBuilder sb, int max);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
  [DllImport("user32.dll")] static extern bool IsWindow(IntPtr hWnd);

  public static long Find(string titlePart) {
    long found = 0;
    EnumWindows((h, l) => {
      if (!IsWindowVisible(h)) return true;
      var sb = new StringBuilder(1024);
      GetWindowText(h, sb, sb.Capacity);
      if (sb.ToString().IndexOf(titlePart, StringComparison.OrdinalIgnoreCase) < 0) return true;
      uint pid;
      GetWindowThreadProcessId(h, out pid);
      try {
        var p = System.Diagnostics.Process.GetProcessById((int)pid);
        if (string.Equals(p.ProcessName, "sublime_text", StringComparison.OrdinalIgnoreCase)) {
          found = h.ToInt64();
          return false;
        }
      } catch {}
      return true;
    }, IntPtr.Zero);
    return found;
  }

  public static bool Alive(long hwnd) {
    return IsWindow(new IntPtr(hwnd));
  }
}
'@

$draft = $env:EDITOR_DRAFT
$deadline = (Get-Date).AddMilliseconds([int]$env:EDITOR_TIMEOUT_MS)
$hwnd = 0
while ((Get-Date) -lt $deadline) {
  $hwnd = [DshWindowProbe]::Find($draft)
  if ($hwnd -ne 0) { break }
  Start-Sleep -Milliseconds 80
}
if ($hwnd -eq 0) { exit 2 }
[Console]::Out.WriteLine('BOUND')
[Console]::Out.Flush()
while ([DshWindowProbe]::Alive($hwnd)) { Start-Sleep -Milliseconds 120 }
exit 0
`

async function launchSublime(exe: string, cwd: string, draft: string): Promise<EditorWindow> {
  const child = spawn(exe, ['-n', draft], { cwd, env: editorEnv(), shell: false, stdio: 'ignore' })
  const childEnded = new Promise<boolean>(resolve => {
    child.once('error', () => resolve(false))
    child.once('close', code => resolve(code === 0))
  })
  const watcher = spawnPowershell(SUBLIME_WATCH_SCRIPT, { EDITOR_DRAFT: basename(draft), EDITOR_TIMEOUT_MS: '15000' })
  let output = ''
  let boundFlag = false
  const binding = Promise.withResolvers<void>()
  let settled = false
  const finishBinding = (error?: unknown) => {
    if (settled) return
    settled = true
    if (error) binding.reject(error)
    else binding.resolve()
  }
  watcher.stdout?.setEncoding('utf8')
  watcher.stdout?.on('data', (chunk: string) => {
    output += chunk
    if (!boundFlag && output.includes('BOUND')) {
      boundFlag = true
      finishBinding()
    }
  })
  watcher.once('error', () => finishBinding(new Error('无法启动窗口探针')))
  watcher.once('close', () => {
    if (output.includes('BOUND')) boundFlag = true
    if (!boundFlag) finishBinding(new Error('未能确认窗口'))
  })
  child.once('error', () => {
    watcher.kill()
    finishBinding(new Error('无法启动编辑器'))
  })
  const closed = new Promise<boolean>(resolve => {
    watcher.once('error', () => resolve(false))
    watcher.once('close', code => resolve(code === 0 && boundFlag))
  })
  await binding.promise.catch(() => {
    throw new EditorError(`无法确认 Sublime Text 独立窗口；请检查权限，关闭本轮残留窗口后再试。草稿位于系统临时目录的 ${basename(dirname(draft))}。`, childEnded)
  })
  return { closed }
}

export function createCudaTextAdapter(configuredExecutable?: () => string | undefined): EditorAdapter {
  const resolve = createExecutableResolver({
    name: 'CudaText',
    filename: 'cudatext.exe',
    findCandidates: cudatextCandidates,
    notFound: '未找到可用的 CudaText 程序文件；请安装 CudaText，或将它的安装目录加入 PATH，或在插件中填写 CudaText 的绝对路径。',
  })
  return {
    id: 'cudatext',
    name: 'CudaText',
    async prepare(cwd) {
      const exe = await resolve(configuredExecutable?.())
      return { launch: draft => launchCudaText(exe, cwd, draft) }
    },
  }
}

export function createSublimeAdapter(configuredExecutable?: () => string | undefined): EditorAdapter {
  const resolve = createExecutableResolver({
    name: 'Sublime Text',
    filename: 'sublime_text.exe',
    findCandidates: sublimeCandidates,
    notFound: '未找到可用的 Sublime Text 程序文件；请安装 Sublime Text，将安装目录加入 PATH，或在插件中填写 sublime_text.exe 的绝对路径。',
  })
  return {
    id: 'sublime',
    name: 'Sublime Text',
    async prepare(cwd) {
      const exe = await resolve(configuredExecutable?.())
      return { launch: draft => launchSublime(exe, cwd, draft) }
    },
  }
}

export const supportedEditors: readonly EditorDescriptor[] = [
  { id: 'cudatext', name: 'CudaText' },
  { id: 'sublime', name: 'Sublime Text' },
]
