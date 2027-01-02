<#
.SYNOPSIS
快速增量打包：只重编指定工作区包，刷新已准备好的运行时，然后直接运行 electron-builder。

.DESCRIPTION
不运行全量 build gates、不重装 node_modules/运行时、默认不运行 smoke。
要求当前工作树已经有完整打包留下的 apps/desktop/.desktop-build/targets/win-x64/{runtime,dsh,electron}。
适用于修改 packages/client/ui-lepal-auth 后复用其余打包缓存；新增/删除包或依赖变化仍应使用完整脚本。
默认启用本地 test 自动更新，把安装包压缩级别临时设为 1 以缩短本地构建时间，并在结束时恢复 .env.windows。
#>
[CmdletBinding()]
param(
  [string]$WorktreePath,
  [string[]]$PackageDir = @('packages/client/ui-lepal-auth'),
  [ValidateRange(0, 9)][int]$CompressionLevel = 1,
  [string]$PortalUrl = 'http://lepal.cmb-leasing.com',
  [string]$UpdateReleaseId = '740f6a3ed25188bf4ece93d7687e1395',
  [string]$UpdateChannel = 'stable',
  [switch]$DisableAutoUpdate,
  [string]$PnpmExe,
  [switch]$AllowTypeErrors,
  [switch]$RunSmoke,
  [switch]$SkipBuild,
  [switch]$SkipPack,
  [switch]$SkipRuntimeUpdate,
  [switch]$SkipBuilder,
  [switch]$CloseRunningPackagedApp,
  [switch]$DryRun
)

$ErrorActionPreference = 'Stop'
if (Test-Path variable:PSNativeCommandUseErrorActionPreference) { $PSNativeCommandUseErrorActionPreference = $false }
. (Join-Path $PSScriptRoot 'LePal.WindowsPackaging.Common.ps1')

$root = Resolve-LePalWorktree $WorktreePath
$pnpm = Resolve-LePalPnpm $PnpmExe
Initialize-LePalToolchainEnvironment
$autoUpdateSettings = Get-LePalAutoUpdateSettings -PortalUrl $PortalUrl -ReleaseId $UpdateReleaseId -Channel $UpdateChannel
if ($DisableAutoUpdate) {
  Remove-Item -Path 'Env:DSH_DESKTOP_UPDATE_CHANNEL' -ErrorAction SilentlyContinue
} else {
  $env:DSH_DESKTOP_UPDATE_CHANNEL = $UpdateChannel
}
$target = Join-Path $root 'apps\desktop\.desktop-build\targets\win-x64'
$packedDsh = Join-Path $target 'packed\dsh'
$logDir = Join-Path $root 'apps\desktop\.desktop-build\lepal-packaging-logs'
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$buildLog = Join-Path $logDir "fast-$stamp-build.log"
$packLog = Join-Path $logDir "fast-$stamp-pack.log"
$runtimeLog = Join-Path $logDir "fast-$stamp-runtime.log"
$builderLog = Join-Path $logDir "fast-$stamp-builder.log"
$smokeLog = Join-Path $logDir "fast-$stamp-smoke.log"
$builderHelper = Join-Path $script:LePalWindowsPackagingRoot 'Invoke-LePalElectronBuilder.mjs'
$smokeHelper = Join-Path $script:LePalWindowsPackagingRoot 'Test-LePalPackagedRuntime.mjs'
$runtimeHelper = Join-Path $script:LePalWindowsPackagingRoot 'Update-LePalRuntimePackages.mjs'
$steps = @()
if (-not $SkipBuild) { $steps += 'BuildChangedPackages' }
if (-not $SkipPack) { $steps += 'RepackChangedPackages' }
if (-not $SkipRuntimeUpdate) { $steps += 'UpdateStagedRuntimeAndDescriptor' }
if (-not $SkipBuilder) { $steps += "ElectronBuilder(compression=$CompressionLevel)" }
if ($RunSmoke) { $steps += 'PackagedRuntimeSmoke' }

if ($DryRun) {
  Write-Host "Worktree:     $root"
  Write-Host "pnpm:         $pnpm"
  Write-Host "Packages:     $($PackageDir -join ', ')"
  Write-Host "Target cache: $target"
  Write-Host "Auto-update:  $(if ($DisableAutoUpdate) { 'disabled' } else { "enabled portal=$PortalUrl releaseId=$UpdateReleaseId channel=$UpdateChannel" })"
  Write-Host "Feedback auth: LePal OAuth via lepal-auth (no static ingest token)"
  Write-Host "Steps:        $($steps -join ' -> ')"
  Write-Host "Logs:         $logDir"
  exit 0
}

$required = @(
  (Join-Path $root 'apps\desktop\.env.windows'),
  (Join-Path $root 'node_modules\.bin\tsc-compat.cmd'),
  (Join-Path $target 'runtime\versions.json'),
  (Join-Path $target 'dsh\desktop-runtime.json'),
  (Join-Path $target 'electron\electron.exe')
)
foreach ($path in $required) {
  if (-not (Test-Path -LiteralPath $path)) {
    throw "Fast packaging prerequisite missing: $path. Run Invoke-LePalPackage.ps1 in this worktree first."
  }
}
if (-not $SkipBuild) {
  foreach ($packageDir in $PackageDir) {
    $pkgRoot = Join-Path $root $packageDir
    if (-not (Test-Path -LiteralPath (Join-Path $pkgRoot 'tsdown.config.ts') -PathType Leaf)) {
      throw "Fast packaging build expects a UI package with package-local tsdown.config.ts: $packageDir"
    }
  }
}

if (-not $SkipBuilder) {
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
}
$envFile = Join-Path $root 'apps\desktop\.env.windows'
$originalEnvBytes = [IO.File]::ReadAllBytes($envFile)
$envBytesChanged = $false
New-Item -ItemType Directory -Force -Path $logDir | Out-Null
$env:LEPAL_PNPM_EXE = $pnpm
$exitCode = 1
Push-Location -LiteralPath $root
try {
  $settingsToWrite = [ordered]@{}
  foreach ($name in @($autoUpdateSettings.Keys)) {
    $settingsToWrite[$name] = $autoUpdateSettings[$name]
  }
  if ($DisableAutoUpdate) { $settingsToWrite['DSH_DESKTOP_UPDATES_DISABLED'] = '1' }
  Set-LePalEnvFileSettings -Path $envFile -OriginalBytes $originalEnvBytes -Settings $settingsToWrite
  $envBytesChanged = $true
  if (-not $SkipBuild) {
    $tsc = Join-Path $root 'node_modules\.bin\tsc-compat.cmd'
    foreach ($packageDir in $PackageDir) {
      Write-LePalStep "Incrementally compiling $packageDir"
      $tsconfig = Join-Path (Join-Path $root $packageDir) 'tsconfig.json'
      $code = Invoke-LePalLoggedCommand -FilePath $tsc -ArgumentList @('-b', $tsconfig, '--pretty', 'false') -LogPath $buildLog
      if ($code -ne 0) {
        if ($AllowTypeErrors) {
          Write-Host "WARNING: TypeScript reported errors for $packageDir; emitted JavaScript will still be bundled (-AllowTypeErrors)." -ForegroundColor Yellow
        } else {
          $exitCode = $code
          throw "TypeScript reported errors for $packageDir. Fix them or pass -AllowTypeErrors to bundle the emitted JavaScript anyway. Log: $buildLog"
        }
      }
      Write-LePalStep "Bundling Host and Client entrypoints for $packageDir"
      $code = Invoke-LePalLoggedCommand -FilePath $pnpm -ArgumentList @('--dir', (Join-Path $root $packageDir), 'run', 'bundle') -LogPath $buildLog
      if ($code -ne 0) { $exitCode = $code; throw "Package bundle failed for $packageDir. Log: $buildLog" }
      foreach ($output in @('lib\index.js', 'lib\client.js')) {
        $path = Join-Path (Join-Path $root $packageDir) $output
        if (-not (Test-Path -LiteralPath $path -PathType Leaf)) { throw "Expected bundle output missing: $path" }
      }
    }
  }

  if (-not $SkipPack) {
    foreach ($packageDir in $PackageDir) {
      Write-LePalStep "Repacking $packageDir into the local package cache"
      $code = Invoke-LePalLoggedCommand -FilePath $pnpm -ArgumentList @('--dir', (Join-Path $root $packageDir), 'pack', '--pack-destination', $packedDsh) -LogPath $packLog
      if ($code -ne 0) { $exitCode = $code; throw "pnpm pack failed for $packageDir. Log: $packLog" }
    }
  }

  if (-not $SkipRuntimeUpdate) {
    Write-LePalStep 'Updating prepared runtime package files and integrity descriptor'
    $runtimeArgs = @('--import', 'tsx/esm', $runtimeHelper, '--root', $root)
    foreach ($packageDir in $PackageDir) { $runtimeArgs += @('--package', $packageDir) }
    $code = Invoke-LePalLoggedCommand -FilePath 'node' -ArgumentList $runtimeArgs -LogPath $runtimeLog
    if ($code -ne 0) { $exitCode = $code; throw "Prepared runtime update failed. Log: $runtimeLog" }
  }

  if (-not $SkipBuilder) {
    Write-LePalStep "Building unsigned installer with electron-builder (compression=$CompressionLevel)"
    $code = Invoke-LePalLoggedCommand -FilePath 'node' -ArgumentList @('--import', 'tsx/esm', $builderHelper, '--root', $root, '--compression', [string]$CompressionLevel) -LogPath $builderLog
    if ($code -ne 0) { $exitCode = $code; throw "electron-builder failed. Log: $builderLog" }
  }

  if ($RunSmoke) {
    Write-LePalStep 'Running packaged runtime smoke test'
    $code = Invoke-LePalLoggedCommand -FilePath 'node' -ArgumentList @('--import', 'tsx/esm', $smokeHelper, '--root', $root, '--pnpm', $pnpm) -LogPath $smokeLog
    if ($code -ne 0) { $exitCode = $code; throw "Packaged runtime smoke failed. Log: $smokeLog" }
  }
  $exitCode = 0
} catch {
  Write-Host "ERROR: $($_.Exception.Message)" -ForegroundColor Red
  if ($exitCode -eq 0) { $exitCode = 1 }
} finally {
  if ($envBytesChanged) { [IO.File]::WriteAllBytes($envFile, $originalEnvBytes) }
  Pop-Location
}

if ($exitCode -ne 0) { exit $exitCode }

$version = (Get-Content -LiteralPath (Join-Path $root 'apps\desktop\package.json') -Raw -Encoding UTF8 | ConvertFrom-Json).version
$artifact = Join-Path $target "unsigned-artifacts\lepal-$version-win-x64-unsigned.exe"
if (-not (Test-Path -LiteralPath $artifact -PathType Leaf)) {
  Write-Host "ERROR: packaging completed but artifact was not found: $artifact" -ForegroundColor Red
  exit 1
}
$item = Get-Item -LiteralPath $artifact
$hash = (Get-FileHash -LiteralPath $artifact -Algorithm SHA256).Hash
if ($SkipBuilder) {
  Write-LePalStep 'Requested fast packaging stages completed (electron-builder skipped; artifact not rebuilt)'
} else {
  Write-LePalStep 'Fast packaging completed'
}
Write-Host "Artifact: $artifact"
Write-Host "Bytes:    $($item.Length)"
Write-Host "Built:    $($item.LastWriteTime.ToString('yyyy-MM-dd HH:mm:ss'))"
Write-Host "SHA-256:  $hash"
if (-not $SkipBuilder) { Write-Host "Log:      $builderLog" }
if ($RunSmoke) { Write-Host "Smoke:    PASS ($smokeLog)" }
exit 0
