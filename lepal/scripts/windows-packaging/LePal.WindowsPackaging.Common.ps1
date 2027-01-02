Set-StrictMode -Version Latest

$script:LePalWindowsPackagingRoot = $PSScriptRoot

function Write-LePalStep {
  param([Parameter(Mandatory = $true)][string]$Message)
  Write-Host ""
  Write-Host "==> $Message" -ForegroundColor Cyan
}

function Resolve-LePalWorktree {
  param([string]$Requested)

  $root = $null
  if (-not [string]::IsNullOrWhiteSpace($Requested)) {
    if (-not (Test-Path -LiteralPath $Requested -PathType Container)) {
      throw "Worktree path does not exist: $Requested"
    }
    $root = (Resolve-Path -LiteralPath $Requested).Path
  } else {
    $cwd = (Get-Location).ProviderPath
    $gitTop = $null
    try {
      $gitTop = & git -C $cwd rev-parse --show-toplevel 2>$null
    } catch {
      $gitTop = $null
    }
    if ($LASTEXITCODE -eq 0 -and $gitTop) {
      $candidate = [IO.Path]::GetFullPath(($gitTop | Select-Object -First 1).Trim())
      if (Test-Path -LiteralPath (Join-Path $candidate 'apps\desktop\package.json')) {
        $root = $candidate
      }
    }
    if (-not $root) {
      $root = [IO.Path]::GetFullPath((Join-Path $script:LePalWindowsPackagingRoot '..\..\..'))
    }
  }
  if (-not (Test-Path -LiteralPath (Join-Path $root 'apps\desktop\package.json'))) {
    throw "Not a LePal repository worktree: $root"
  }
  return $root.TrimEnd('\', '/')
}

function Resolve-LePalPnpm {
  param([string]$Explicit)

  if (-not [string]::IsNullOrWhiteSpace($Explicit)) {
    if (Test-Path -LiteralPath $Explicit -PathType Leaf) {
      return (Resolve-Path -LiteralPath $Explicit).Path
    }
    $command = Get-Command $Explicit -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($command) { return $command.Source }
    throw "pnpm executable not found: $Explicit"
  }
  $candidates = @(
    (Join-Path $env:APPDATA 'npm\node_modules\pnpm\pnpm.exe'),
    (Join-Path $env:APPDATA 'npm\pnpm.exe'),
    (Join-Path $env:APPDATA 'npm\pnpm.cmd')
  )
  foreach ($candidate in $candidates) {
    if (Test-Path -LiteralPath $candidate -PathType Leaf) { return $candidate }
  }
  $command = Get-Command pnpm.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($command) { return $command.Source }
  $command = Get-Command pnpm.cmd -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($command) { return $command.Source }
  throw 'pnpm was not found. Pass -PnpmExe or add pnpm to PATH.'
}

function Add-LePalPathIfPresent {
  param([string]$Directory)
  if (-not (Test-Path -LiteralPath $Directory -PathType Container)) { return }
  $parts = $env:Path -split ';'
  if ($parts -notcontains $Directory) {
    $env:Path = "$Directory;$env:Path"
  }
}

function Initialize-LePalToolchainEnvironment {
  $toolchain = @('D:\dotnet', (Join-Path $env:LOCALAPPDATA 'Programs\PowerShell\7'))
  foreach ($directory in $toolchain) { Add-LePalPathIfPresent $directory }
  if (Test-Path -LiteralPath 'D:\dotnet\dotnet.exe') {
    if (-not $env:DOTNET_ROOT) { $env:DOTNET_ROOT = 'D:\dotnet' }
  }
  if (Test-Path -LiteralPath 'D:\dsh-offline\nuget-packages' -PathType Container) {
    if (-not $env:NUGET_PACKAGES) { $env:NUGET_PACKAGES = 'D:\dsh-offline\nuget-packages' }
  }
  foreach ($name in @('ELECTRON_RUN_AS_NODE', 'HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY')) {
    Remove-Item -Path "Env:$name" -ErrorAction SilentlyContinue
  }
  $env:NO_PROXY = '192.168.99.100'
  $env:DSH_TELEMETRY_DISABLED = '1'
  $env:DSH_RESOURCE_DOWNLOAD_TIMEOUT_MS = '900000'
  $env:DOTNET_CLI_TELEMETRY_OPTOUT = '1'
  $env:DOTNET_NOLOGO = '1'
  $env:ELECTRON_MIRROR = 'https://npmmirror.com/mirrors/electron/'
  $env:ELECTRON_BUILDER_BINARIES_MIRROR = 'https://npmmirror.com/mirrors/electron-builder-binaries/'
  if (Test-Path -LiteralPath 'D:\electron-builder-cache' -PathType Container) {
    $env:ELECTRON_BUILDER_CACHE = 'D:\electron-builder-cache'
  }
}

function Get-LePalMainWorktreeRoot {
  param([Parameter(Mandatory = $true)][string]$Root)
  $common = $null
  try {
    $common = & git -C $Root rev-parse --path-format=absolute --git-common-dir 2>$null
  } catch {
    $common = $null
  }
  if ($LASTEXITCODE -eq 0 -and $common) {
    $commonPath = [IO.Path]::GetFullPath(($common | Select-Object -First 1).Trim())
    if ((Split-Path -Leaf $commonPath) -eq '.git') {
      $main = Split-Path -Parent $commonPath
      if (Test-Path -LiteralPath (Join-Path $main 'apps\desktop\package.json')) {
        return $main.TrimEnd('\', '/')
      }
    }
  }
  return $Root
}

function Find-LePalElectronArchive {
  param(
    [Parameter(Mandatory = $true)][string]$Root,
    [Parameter(Mandatory = $true)][string]$SharedCacheRoot
  )
  $manifestPath = Join-Path $Root 'apps\desktop\node_modules\electron\package.json'
  if (-not (Test-Path -LiteralPath $manifestPath -PathType Leaf)) { return $null }
  $version = (Get-Content -LiteralPath $manifestPath -Raw -Encoding UTF8 | ConvertFrom-Json).version
  $filename = "electron-v$version-win32-x64.zip"
  $directories = @(
    (Join-Path $SharedCacheRoot 'downloads'),
    (Join-Path $Root 'apps\desktop\.desktop-build\downloads')
  ) | Select-Object -Unique
  $found = @()
  foreach ($directory in $directories) {
    if (-not (Test-Path -LiteralPath $directory -PathType Container)) { continue }
    $found += Get-ChildItem -LiteralPath $directory -Recurse -Filter $filename -File -ErrorAction SilentlyContinue
  }
  $latest = $found | Sort-Object LastWriteTime -Descending | Select-Object -First 1
  if ($latest) { return $latest.FullName }
  return $null
}

function Get-LePalLockingProcesses {
  param([Parameter(Mandatory = $true)][string]$Root)
  $prefix = (Join-Path $Root 'apps\desktop\.desktop-build\targets\win-x64\unsigned-artifacts\win-unpacked\').Replace('/', '\')
  $matches = @()
  try {
    $matches = @(Get-CimInstance Win32_Process -Filter "Name='LePal.exe'" -ErrorAction SilentlyContinue | Where-Object {
      $_.ExecutablePath -and $_.ExecutablePath.StartsWith($prefix, [StringComparison]::OrdinalIgnoreCase)
    })
  } catch {
    $matches = @()
  }
  return $matches
}

function Invoke-LePalLoggedCommand {
  param(
    [Parameter(Mandatory = $true)][string]$FilePath,
    [string[]]$ArgumentList = @(),
    [Parameter(Mandatory = $true)][string]$LogPath
  )
  $previous = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try {
    & $FilePath @ArgumentList 2>&1 | Tee-Object -FilePath $LogPath -Append | ForEach-Object { [Console]::WriteLine($_) }
    $code = $LASTEXITCODE
  } finally {
    $ErrorActionPreference = $previous
  }
  return [int]$code
}

function Get-LePalAutoUpdateSettings {
  param(
    [Parameter(Mandatory = $true)][string]$PortalUrl,
    [Parameter(Mandatory = $true)][string]$ReleaseId,
    [Parameter(Mandatory = $true)][string]$Channel
  )
  $origin = $PortalUrl.Trim().TrimEnd('/')
  if ($origin -notmatch '^https?://[^/?#]+$') {
    throw "PortalUrl must be a plain HTTP(S) origin without path, query, or fragment: $PortalUrl"
  }
  if ($ReleaseId -notmatch '^[a-f0-9]{32}$') {
    throw "UpdateReleaseId must contain 32 lowercase hexadecimal characters: $ReleaseId"
  }
  if ([string]::IsNullOrWhiteSpace($Channel)) { throw 'UpdateChannel must not be empty' }
  $mandatory = [ordered]@{
    allowedAuthOrigins = @($origin)
    allowedPageOrigins = @($origin)
  } | ConvertTo-Json -Compress
  return [ordered]@{
    LEPAL_PORTAL_URL = $origin
    DSH_DESKTOP_UPDATES_DISABLED = '0'
    DSH_DESKTOP_AUTO_UPDATE_ENV = 'test'
    DOWNLOAD_TEST_ORIGIN = ''
    DOWNLOAD_TEST_RELEASE_ID = $ReleaseId
    LEPAL_FEEDBACK_SERVER_TOKEN = ''
    DSH_DESKTOP_MANDATORY_UPDATE_TEST_ORIGIN = ''
    DSH_DESKTOP_MANDATORY_UPDATE_CONFIG = "'$mandatory'"
  }
}

function Set-LePalEnvFileSettings {
  param(
    [Parameter(Mandatory = $true)][string]$Path,
    [Parameter(Mandatory = $true)][byte[]]$OriginalBytes,
    [Parameter(Mandatory = $true)][System.Collections.IDictionary]$Settings
  )
  $text = [Text.Encoding]::UTF8.GetString($OriginalBytes)
  foreach ($name in @($Settings.Keys)) {
    $pattern = '(?m)^' + [regex]::Escape([string]$name) + '=.*(?:\r?\n|$)'
    $text = [regex]::Replace($text, $pattern, '')
  }
  $text = $text.TrimEnd("`r", "`n") + "`r`n"
  foreach ($name in @($Settings.Keys)) {
    $text += "$name=$($Settings[$name])`r`n"
  }
  [IO.File]::WriteAllText($Path, $text, [Text.UTF8Encoding]::new($false))
}

function Set-LePalEnvFileSetting {
  param(
    [Parameter(Mandatory = $true)][string]$Path,
    [Parameter(Mandatory = $true)][byte[]]$OriginalBytes,
    [Parameter(Mandatory = $true)][string]$Name,
    [Parameter(Mandatory = $true)][string]$Value
  )
  $settings = [ordered]@{}
  $settings[$Name] = $Value
  Set-LePalEnvFileSettings -Path $Path -OriginalBytes $OriginalBytes -Settings $settings
}
