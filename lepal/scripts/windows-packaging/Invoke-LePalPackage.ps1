<#
.SYNOPSIS
Windows x64 unsigned 完整缓存打包（官方 build gates + prepare + electron-builder + smoke）。

.DESCRIPTION
默认在当前 Git 工作树打包；从链接工作树运行时会复用主工作树的下载与 pnpm 缓存。
默认启用本地 test 自动更新并把 .env.windows 指向本地 LePal 门户；临时关闭 HKCU 系统代理，
并临时为本次运行设置 Desktop 包并行度，结束后恢复原状。
打包日志写入当前工作树的 apps/desktop/.desktop-build/lepal-packaging-logs。
#>
[CmdletBinding()]
param(
  [string]$WorktreePath,
  [ValidateRange(1, 32)][int]$GateConcurrency = 1,
  [ValidateRange(0, 32)][int]$PackConcurrency = 8,
  [string]$PortalUrl = 'http://lepal.cmb-leasing.com',
  [string]$UpdateReleaseId = '740f6a3ed25188bf4ece93d7687e1395',
  [string]$UpdateChannel = 'stable',
  [switch]$DisableAutoUpdate,
  [string]$PnpmExe,
  [switch]$SkipInstall,
  [switch]$SkipPreflight,
  [switch]$NoProxyToggle,
  [switch]$CloseRunningPackagedApp,
  [switch]$DryRun
)

$ErrorActionPreference = 'Stop'
if (Test-Path variable:PSNativeCommandUseErrorActionPreference) { $PSNativeCommandUseErrorActionPreference = $false }
. (Join-Path $PSScriptRoot 'LePal.WindowsPackaging.Common.ps1')

$root = Resolve-LePalWorktree $WorktreePath
$pnpm = Resolve-LePalPnpm $PnpmExe
Initialize-LePalToolchainEnvironment
$mainRoot = Get-LePalMainWorktreeRoot $root
$sharedCacheRoot = Join-Path $mainRoot 'apps\desktop\.desktop-build'
if ($mainRoot -ne $root -and (Test-Path -LiteralPath $sharedCacheRoot -PathType Container)) {
  $env:DSH_DESKTOP_PACKAGE_CACHE_DIR = $sharedCacheRoot
}
$env:DSH_GATE_CONCURRENCY = [string]$GateConcurrency
$archive = Find-LePalElectronArchive -Root $root -SharedCacheRoot $sharedCacheRoot
if ($archive) { $env:DSH_DESKTOP_ELECTRON_ARCHIVE = $archive }
$autoUpdateSettings = Get-LePalAutoUpdateSettings -PortalUrl $PortalUrl -ReleaseId $UpdateReleaseId -Channel $UpdateChannel
if ($DisableAutoUpdate) {
  Remove-Item -Path 'Env:DSH_DESKTOP_UPDATE_CHANNEL' -ErrorAction SilentlyContinue
} else {
  $env:DSH_DESKTOP_UPDATE_CHANNEL = $UpdateChannel
}

$logDir = Join-Path $root 'apps\desktop\.desktop-build\lepal-packaging-logs'
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$packageLog = Join-Path $logDir "full-$stamp-package.log"
$checkLog = Join-Path $logDir "full-$stamp-check.log"
$installLog = Join-Path $logDir "full-$stamp-install.log"
$metaLog = Join-Path $logDir "full-$stamp.meta.txt"

if ($DryRun) {
  Write-Host "Worktree:             $root"
  Write-Host "Main worktree:        $mainRoot"
  Write-Host "Shared cache root:    $(if ($env:DSH_DESKTOP_PACKAGE_CACHE_DIR) { $env:DSH_DESKTOP_PACKAGE_CACHE_DIR } else { '(target default)' })"
  Write-Host "pnpm:                 $pnpm"
  Write-Host "Pack concurrency:     $PackConcurrency"
  Write-Host "Gate concurrency:     $GateConcurrency"
  Write-Host "Auto-update:          $(if ($DisableAutoUpdate) { 'disabled' } else { "enabled portal=$PortalUrl releaseId=$UpdateReleaseId channel=$UpdateChannel" })"
  Write-Host "Feedback auth:        LePal OAuth via lepal-auth (no static ingest token)"
  Write-Host "Cached Electron zip:  $(if ($archive) { $archive } else { '(not found; normal download path)' })"
  Write-Host "Logs:                 $logDir"
  exit 0
}

if (-not (Test-Path -LiteralPath (Join-Path $root 'apps\desktop\.env.windows') -PathType Leaf)) {
  throw "Missing apps\desktop\.env.windows in $root"
}
New-Item -ItemType Directory -Force -Path $logDir | Out-Null

$locking = @(Get-LePalLockingProcesses -Root $root)
if ($locking.Count -gt 0) {
  $pids = ($locking | Select-Object -ExpandProperty ProcessId | Sort-Object -Unique) -join ', '
  if (-not $CloseRunningPackagedApp) {
    throw "The old packaged app is locking win-unpacked\LePal.exe (PID: $pids). Close it or pass -CloseRunningPackagedApp."
  }
  Write-LePalStep "Closing old packaged app instance(s): $pids"
  $lockingIds = @($locking | Select-Object -ExpandProperty ProcessId)
  $roots = @($locking | Where-Object { $lockingIds -notcontains $_.ParentProcessId } | Select-Object -ExpandProperty ProcessId | Sort-Object -Unique)
  foreach ($pidValue in $roots) {
    & taskkill.exe /PID $pidValue /T /F | Out-Null
  }
  Start-Sleep -Seconds 2
}

$envFile = Join-Path $root 'apps\desktop\.env.windows'
$originalEnvBytes = [IO.File]::ReadAllBytes($envFile)
$envBytesChanged = $false
$inet = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Internet Settings'
$originalProxy = (Get-ItemProperty -Path $inet -Name ProxyEnable).ProxyEnable
$proxyChanged = $false
$exitCode = 1
Push-Location -LiteralPath $root

try {
  $settingsToWrite = [ordered]@{}
  if ($PackConcurrency -gt 0) {
    $settingsToWrite['DSH_DESKTOP_WINDOWS_PACK_CONCURRENCY'] = [string]$PackConcurrency
  }
  foreach ($name in @($autoUpdateSettings.Keys)) {
    $settingsToWrite[$name] = $autoUpdateSettings[$name]
  }
  if ($DisableAutoUpdate) { $settingsToWrite['DSH_DESKTOP_UPDATES_DISABLED'] = '1' }
  if ($settingsToWrite.Count -gt 0) {
    Set-LePalEnvFileSettings -Path $envFile -OriginalBytes $originalEnvBytes -Settings $settingsToWrite
    $envBytesChanged = $true
  }
  if (-not $NoProxyToggle) {
    Set-ItemProperty -Path $inet -Name ProxyEnable -Value 0
    $proxyChanged = $true
  }
  @(
    "startedAt=$((Get-Date).ToString('o'))"
    "worktree=$root"
    "commit=$(& git -C $root rev-parse HEAD)"
    "branch=$(& git -C $root branch --show-current)"
    "gateConcurrency=$GateConcurrency"
    "packConcurrency=$PackConcurrency"
    "autoUpdateEnabled=$(-not $DisableAutoUpdate)"
    "portalUrl=$(if ($DisableAutoUpdate) { '' } else { $PortalUrl })"
    "updateReleaseId=$(if ($DisableAutoUpdate) { '' } else { $UpdateReleaseId })"
    "updateChannel=$(if ($DisableAutoUpdate) { '' } else { $UpdateChannel })"
    "feedbackAuth=oauth2-via-lepal-auth"
    "electronArchive=$archive"
    "proxyWasEnabled=$originalProxy"
  ) | Set-Content -LiteralPath $metaLog -Encoding UTF8

  if (-not $SkipInstall) {
    Write-LePalStep "Synchronizing dependencies in $root"
    $installArgs = @('install', '--frozen-lockfile')
    if (Test-Path -LiteralPath 'D:\.pnpm-store' -PathType Container) {
      $installArgs += @('--store-dir', 'D:\.pnpm-store')
    }
    $code = Invoke-LePalLoggedCommand -FilePath $pnpm -ArgumentList $installArgs -LogPath $installLog
    if ($code -ne 0) { $exitCode = $code; throw "pnpm install failed. Log: $installLog" }
  }

  if (-not $archive) {
    $archive = Find-LePalElectronArchive -Root $root -SharedCacheRoot $sharedCacheRoot
    if ($archive) { $env:DSH_DESKTOP_ELECTRON_ARCHIVE = $archive }
  }
  if (-not $SkipPreflight) {
    Write-LePalStep 'Running desktop package preflight'
    $code = Invoke-LePalLoggedCommand -FilePath $pnpm -ArgumentList @('run', 'package:desktop:win:x64:unsigned', '--check') -LogPath $checkLog
    if ($code -ne 0) { $exitCode = $code; throw "Desktop package preflight failed. Log: $checkLog" }
  }

  Write-LePalStep "Running full Windows x64 unsigned packaging (GateConcurrency=$GateConcurrency, PackConcurrency=$PackConcurrency)"
  Write-Host "Live log: $packageLog"
  $code = Invoke-LePalLoggedCommand -FilePath $pnpm -ArgumentList @('run', 'package:desktop:win:x64:unsigned') -LogPath $packageLog
  if ($code -ne 0) { $exitCode = $code; throw "Packaging failed with exit code $code. Log: $packageLog" }
  $exitCode = 0
} catch {
  Write-Host "ERROR: $($_.Exception.Message)" -ForegroundColor Red
  if ($exitCode -eq 0) { $exitCode = 1 }
} finally {
  if ($envBytesChanged) { [IO.File]::WriteAllBytes($envFile, $originalEnvBytes) }
  if ($proxyChanged) { Set-ItemProperty -Path $inet -Name ProxyEnable -Value $originalProxy }
  Pop-Location
}

if ($exitCode -ne 0) { exit $exitCode }

$version = (Get-Content -LiteralPath (Join-Path $root 'apps\desktop\package.json') -Raw -Encoding UTF8 | ConvertFrom-Json).version
$artifact = Join-Path $root "apps\desktop\.desktop-build\targets\win-x64\unsigned-artifacts\lepal-$version-win-x64-unsigned.exe"
if (-not (Test-Path -LiteralPath $artifact -PathType Leaf)) {
  Write-Host "ERROR: packaging reported success but artifact was not found: $artifact" -ForegroundColor Red
  exit 1
}
$item = Get-Item -LiteralPath $artifact
$hash = (Get-FileHash -LiteralPath $artifact -Algorithm SHA256).Hash
@(
  "version=$version"
  "artifact=$artifact"
  "bytes=$($item.Length)"
  "builtAt=$($item.LastWriteTime.ToString('yyyy-MM-dd HH:mm:ss'))"
  "sha256=$hash"
  "packageLog=$packageLog"
) | Add-Content -LiteralPath $metaLog -Encoding UTF8
Write-LePalStep 'Packaging completed'
Write-Host "Artifact: $artifact"
Write-Host "Bytes:    $($item.Length)"
Write-Host "SHA-256:  $hash"
Write-Host "Log:      $packageLog"
exit 0
