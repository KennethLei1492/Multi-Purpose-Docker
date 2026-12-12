<#
.SYNOPSIS
    One-click start for the Advanced AI models chat page (http://localhost:7860), run by Start-AI.cmd.

.DESCRIPTION
    1. Starts Docker Desktop if it is not running, and waits for it.
    2. Finds your private Advanced-AI-Technique-Models clone (AI_MODELS_DIR in .env, or the sibling folder
       "Advanced AI Technique Models").
    3. Builds the local-only `ai` image (the first build downloads the public base image; later builds take seconds
       unless the models changed) and starts the container.
    4. The first time, signs Claude Code in to your claude.ai Max plan inside the container (you open the link it
       prints, approve, and paste the code back). The sign-in is kept in the mpd-home volume.
    5. Opens the chat page in your browser.

.EXAMPLE
    .\Start-AI.cmd                       # double-click, or run from a terminal
.EXAMPLE
    .\tools\start-ai.ps1 -CreateShortcut # put an "AI Models" button on the desktop
    .\tools\start-ai.ps1 -SignIn         # sign in again (another account, or after signing out)
    .\tools\start-ai.ps1 -Stop           # stop the container (the sign-in and workspace stay)
    .\tools\start-ai.ps1 -Rebuild        # rebuild from scratch, e.g. after pulling model changes
.EXAMPLE
    .\tools\start-ai.ps1 -MemoryGB 12 -Cpus 14   # give Docker (WSL 2) more RAM and CPUs; asks first, restarts Docker
    .\tools\start-ai.ps1 -PowerMode BestPerformance   # let the CPU run at full speed while plugged in; asks first
#>
[CmdletBinding()]
param(
    [switch]$CreateShortcut,
    [switch]$SignIn,
    [switch]$Stop,
    [switch]$Rebuild,
    [switch]$NoBrowser,
    [int]$MemoryGB = 0,
    [int]$Cpus = 0,
    [int]$SwapGB = -1,
    [ValidateSet('BestPerformance', 'Balanced', 'BestEfficiency')]
    [string]$PowerMode = ''
)

$ErrorActionPreference = 'Continue'
$Root = Split-Path -Parent $PSScriptRoot
$Url = 'http://localhost:7860'
$Compose = @('compose', '--profile', 'ai')

function Write-Step([string]$Message) { Write-Host "==> $Message" -ForegroundColor Cyan }
function Write-Info([string]$Message) { Write-Host "    $Message" }
function Stop-WithError([string]$Message) {
    Write-Host ""
    Write-Host "    ! $Message" -ForegroundColor Yellow
    exit 1
}

# --- desktop button ----------------------------------------------------------------------------------------
if ($CreateShortcut) {
    $desktop = [Environment]::GetFolderPath('Desktop')
    $link = Join-Path $desktop 'AI Models.lnk'
    $shell = New-Object -ComObject WScript.Shell
    $sc = $shell.CreateShortcut($link)
    $sc.TargetPath = Join-Path $Root 'Start-AI.cmd'
    $sc.WorkingDirectory = $Root
    $sc.Description = 'Start the Advanced AI models chat page (Docker)'
    $dockerIcon = Join-Path $env:ProgramFiles 'Docker\Docker\Docker Desktop.exe'
    if (Test-Path $dockerIcon) { $sc.IconLocation = "$dockerIcon,0" }
    $sc.Save()
    Write-Step "Desktop button created: $link"
    exit 0
}

# --- 0. more CPU / memory for Docker (WSL 2) ----------------------------------------------------------------
# Docker Desktop on Windows runs in the WSL 2 VM, which by default gets half of the RAM. Its limits live in
# %UserProfile%\.wslconfig ([wsl2] memory / processors / swap) and take effect after `wsl --shutdown`.
if ($MemoryGB -gt 0 -or $Cpus -gt 0 -or $SwapGB -ge 0) {
    Write-Step 'Docker resources (WSL 2)'
    $totalGB = [math]::Floor((Get-CimInstance Win32_ComputerSystem).TotalPhysicalMemory / 1GB)
    $cores = (Get-CimInstance Win32_Processor | Measure-Object -Property NumberOfLogicalProcessors -Sum).Sum
    if ($MemoryGB -gt 0 -and ($MemoryGB -lt 2 -or $MemoryGB -gt ($totalGB - 2))) { Stop-WithError "MemoryGB must be between 2 and $($totalGB - 2) on this computer ($totalGB GB installed; leave some for Windows)." }
    if ($Cpus -gt 0 -and $Cpus -gt $cores) { Stop-WithError "Cpus must be at most $cores on this computer." }
    $cfg = Join-Path $env:USERPROFILE '.wslconfig'
    $lines = @()
    if (Test-Path $cfg) { $lines = @(Get-Content -LiteralPath $cfg) }
    $want = [ordered]@{}
    if ($MemoryGB -gt 0) { $want['memory'] = "$($MemoryGB)GB" }
    if ($Cpus -gt 0) { $want['processors'] = "$Cpus" }
    if ($SwapGB -ge 0) { $want['swap'] = "$($SwapGB)GB" }
    # rewrite the keys inside [wsl2], keep everything else
    $out = New-Object System.Collections.Generic.List[string]
    $section = ''; $done = @{}
    foreach ($l in $lines) {
        if ($l -match '^\s*\[(.+)\]\s*$') {
            if ($section -eq 'wsl2') { foreach ($k in $want.Keys) { if (-not $done[$k]) { $out.Add("$k=$($want[$k])"); $done[$k] = $true } } }
            $section = $Matches[1].Trim().ToLower()
            $out.Add($l); continue
        }
        if ($section -eq 'wsl2' -and $l -match '^\s*([A-Za-z]+)\s*=' -and $want.Contains($Matches[1].ToLower())) {
            $k = $Matches[1].ToLower(); $out.Add("$k=$($want[$k])"); $done[$k] = $true; continue
        }
        $out.Add($l)
    }
    if ($section -eq 'wsl2') { foreach ($k in $want.Keys) { if (-not $done[$k]) { $out.Add("$k=$($want[$k])"); $done[$k] = $true } } }
    if (-not ($lines | Where-Object { $_ -match '^\s*\[wsl2\]\s*$' })) { $out.Add('[wsl2]'); foreach ($k in $want.Keys) { $out.Add("$k=$($want[$k])") } }
    Write-Info "This computer: $totalGB GB RAM, $cores logical CPUs. New WSL 2 settings in $($cfg):"
    $out | ForEach-Object { Write-Info "  $_" }
    $running = 0
    try { $running = @((Invoke-RestMethod -Uri "$Url/api/state" -TimeoutSec 3).active).Count } catch { }
    if ($running -gt 0) { Write-Host "    ! $running prompt(s) are running on the page; restarting Docker interrupts them (builds can be resumed later)." -ForegroundColor Yellow }
    $answer = Read-Host '    Apply this and restart Docker Desktop now? [y/N]'
    if ($answer -notmatch '^[yY]') { Write-Info 'Nothing changed.'; exit 0 }
    if (Test-Path $cfg) { Copy-Item -LiteralPath $cfg -Destination "$cfg.bak-$(Get-Date -Format yyyyMMdd-HHmmss)" }
    [System.IO.File]::WriteAllLines($cfg, $out, (New-Object System.Text.UTF8Encoding $false))
    Write-Info 'Stopping Docker Desktop and WSL...'
    Get-Process -Name 'Docker Desktop' -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
    & wsl.exe --shutdown
    Start-Sleep -Seconds 5
    Write-Info 'Done. Docker starts again below with the new limits.'
}

# --- 0a. Windows power mode --------------------------------------------------------------------------------
# On laptops, Windows' power mode (Settings > System > Power & battery) caps how fast the CPU may run, and
# "Best power efficiency" throttles everything Docker does. -PowerMode sets the mode used while plugged in.
$PowerModes = [ordered]@{
    BestEfficiency  = [guid]'961cc777-2547-4f9d-8174-7d86181b8a7a'
    Balanced        = [guid]'00000000-0000-0000-0000-000000000000'
    BestPerformance = [guid]'ded574b5-45a0-4f42-8737-46345c09c238'
}
$PowerModeNames = @{ BestEfficiency = 'Best power efficiency'; Balanced = 'Balanced'; BestPerformance = 'Best performance'; Custom = 'a custom mode' }
function Initialize-PowerModeApi {
    if (-not ('MpdPower.Overlay' -as [type])) {
        Add-Type -Namespace MpdPower -Name Overlay -MemberDefinition @'
[DllImport("powrprof.dll")] public static extern uint PowerGetActualOverlayScheme(out Guid scheme);
[DllImport("powrprof.dll")] public static extern uint PowerGetEffectiveOverlayScheme(out Guid scheme);
[DllImport("powrprof.dll")] public static extern uint PowerSetActiveOverlayScheme(Guid scheme);
'@
    }
}
function Get-PowerModeName {
    try {
        Initialize-PowerModeApi
        # the mode in force for the current power source ("effective" can lag behind a change)
        $g = [guid]::Empty
        $rc = 1
        try { $rc = [MpdPower.Overlay]::PowerGetActualOverlayScheme([ref]$g) } catch { }
        if ($rc -ne 0 -and [MpdPower.Overlay]::PowerGetEffectiveOverlayScheme([ref]$g) -ne 0) { return $null }
        foreach ($k in $PowerModes.Keys) { if ($PowerModes[$k] -eq $g) { return $k } }
        return 'Custom'
    } catch { return $null }
}
$currentMode = Get-PowerModeName
if ($PowerMode) {
    Write-Step 'Windows power mode (while plugged in)'
    $onBattery = $false
    try { $onBattery = ((Get-CimInstance Win32_Battery -ErrorAction Stop | Select-Object -First 1).BatteryStatus -eq 1) } catch { }
    if ($null -eq $currentMode) { Stop-WithError 'Windows did not report its power mode. Use Settings > System > Power & battery > Power mode.' }
    if ($onBattery) { Stop-WithError 'Plug in the charger first: this changes the mode Windows uses while plugged in.' }
    Write-Info "Now: $($PowerModeNames[$currentMode])"
    if ($currentMode -eq $PowerMode) {
        Write-Info 'Already set. Nothing changed.'
    } else {
        Write-Info "Change to: $($PowerModeNames[$PowerMode]). Builds run faster; the laptop runs warmer and its fan louder."
        Write-Info 'Change it back any time with -PowerMode Balanced, or in Settings > System > Power & battery.'
        $answer = Read-Host '    Change the power mode now? [y/N]'
        if ($answer -match '^[yY]') {
            $rc = [MpdPower.Overlay]::PowerSetActiveOverlayScheme($PowerModes[$PowerMode])
            $now = Get-PowerModeName
            if ($rc -eq 0 -and $now -eq $PowerMode) { Write-Info "Done: $($PowerModeNames[$now])." }
            else { Write-Host "    ! Windows did not take the change (code $rc). Use Settings > System > Power & battery > Power mode." -ForegroundColor Yellow }
        } else {
            Write-Info 'Nothing changed.'
        }
    }
} elseif ($currentMode -eq 'BestEfficiency') {
    Write-Host "    Tip: Windows' power mode is 'Best power efficiency', which slows the models down." -ForegroundColor Yellow
    Write-Host '         For full speed while plugged in: .\Start-AI.cmd -PowerMode BestPerformance' -ForegroundColor Yellow
}

# --- 1. Docker ---------------------------------------------------------------------------------------------
Write-Step 'Docker'
$docker = Get-Command docker -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
if ($docker) { $docker = $docker.Source }
else {
    $candidate = Join-Path $env:ProgramFiles 'Docker\Docker\resources\bin\docker.exe'
    if (Test-Path $candidate) {
        $docker = $candidate
        $env:Path = (Split-Path $candidate) + ';' + $env:Path
    }
}
if (-not $docker) {
    Stop-WithError 'Docker Desktop is not installed. Install it (winget install -e --id Docker.DockerDesktop), then run this again.'
}

& $docker info *> $null
if ($LASTEXITCODE -ne 0) {
    $desktopExe = Join-Path $env:ProgramFiles 'Docker\Docker\Docker Desktop.exe'
    if (-not (Test-Path $desktopExe)) { Stop-WithError "Docker is installed but its engine isn't running, and Docker Desktop wasn't found at $desktopExe." }
    Write-Info 'starting Docker Desktop (the first start can take a few minutes)...'
    Start-Process -FilePath $desktopExe | Out-Null
    $deadline = (Get-Date).AddMinutes(6)
    do {
        Start-Sleep -Seconds 5
        & $docker info *> $null
    } until ($LASTEXITCODE -eq 0 -or (Get-Date) -gt $deadline)
    if ($LASTEXITCODE -ne 0) {
        Stop-WithError 'Docker Desktop did not finish starting. Open it, wait for "Engine running", then run this again.'
    }
}
Write-Info 'engine running'

# --- 2. the private models clone ----------------------------------------------------------------------------
Write-Step 'Advanced-AI-Technique-Models'
$modelsDir = $env:AI_MODELS_DIR
$envFile = Join-Path $Root '.env'
if (-not $modelsDir -and (Test-Path $envFile)) {
    $line = Select-String -LiteralPath $envFile -Pattern '^\s*AI_MODELS_DIR\s*=\s*(.+?)\s*$' | Select-Object -First 1
    if ($line) { $modelsDir = $line.Matches[0].Groups[1].Value.Trim('"', "'") }
}
if (-not $modelsDir) { $modelsDir = Join-Path (Split-Path -Parent $Root) 'Advanced AI Technique Models' }
$pyproject = Join-Path $modelsDir 'pyproject.toml'
if (-not (Test-Path $pyproject) -or -not (Select-String -LiteralPath $pyproject -Pattern 'prebuilt-ai-technique-models' -Quiet)) {
    Stop-WithError ("The models were not found at '$modelsDir'. Clone your private repository there " +
        '(gh repo clone KennethLei1492/Advance-AI-Technique-Models "<folder>"), or set AI_MODELS_DIR in .env to its folder.')
}
$env:AI_MODELS_DIR = (Resolve-Path $modelsDir).Path
Write-Info $env:AI_MODELS_DIR

Push-Location $Root
try {
    if ($Stop) {
        Write-Step 'Stopping the AI container'
        & $docker @Compose stop ai
        exit $LASTEXITCODE
    }

    # --- 3. build and start ---------------------------------------------------------------------------------
    Write-Step 'Building the local AI image (first time: a large download, then seconds)'
    $buildArgs = @('build', 'ai')
    if ($Rebuild) { $buildArgs += '--no-cache' }
    & $docker @Compose @buildArgs
    if ($LASTEXITCODE -ne 0) { Stop-WithError 'The image build failed; the messages above say why.' }

    Write-Step 'Starting the container'
    & $docker @Compose up -d ai
    if ($LASTEXITCODE -ne 0) { Stop-WithError 'The container did not start; see the messages above.' }

    # --- 4. Claude Code sign-in (Max plan) ------------------------------------------------------------------
    Write-Step 'Claude Code sign-in'
    $status = $null
    for ($i = 0; $i -lt 10 -and -not $status; $i++) {
        $json = & $docker @Compose exec -T ai claude auth status --json 2>$null
        if ($json) { try { $status = ($json | Out-String) | ConvertFrom-Json } catch { $status = $null } }
        if (-not $status) { Start-Sleep -Seconds 2 }
    }
    $signedIn = $status -and $status.loggedIn -and $status.authMethod -eq 'claude.ai'
    if ($SignIn -or -not $signedIn) {
        Write-Host ''
        Write-Host '    Sign in with the claude.ai account that has your Max plan:' -ForegroundColor White
        Write-Host '      1. open the link printed below in your browser and approve;'
        Write-Host '      2. copy the code the page shows and paste it here, then press Enter.'
        Write-Host '    (Choose the Claude subscription login, not the Anthropic Console: Console logins bill API usage.)'
        Write-Host ''
        & $docker @Compose exec ai claude auth login --claudeai
        $json = & $docker @Compose exec -T ai claude auth status --json 2>$null
        try { $status = ($json | Out-String) | ConvertFrom-Json } catch { $status = $null }
        $signedIn = $status -and $status.loggedIn -and $status.authMethod -eq 'claude.ai'
        if (-not $signedIn) { Stop-WithError 'Not signed in yet. Run the start button again to retry.' }
        & $docker @Compose exec -T ai mpd-ai-plugin | Out-Null
    }
    $plan = if ($status.subscriptionType) { $status.subscriptionType } else { 'unknown' }
    Write-Info "signed in with claude.ai ($plan plan)"
    if ($plan -ne 'max') { Write-Info "note: the page only accepts the Max plan unless PIPELINE_CLAUDE_PLANS in .env lists '$plan'." }

    # --- 5. open the page -----------------------------------------------------------------------------------
    Write-Step "Waiting for the chat page at $Url"
    $ready = $false
    $deadline = (Get-Date).AddMinutes(3)
    do {
        try {
            $r = Invoke-WebRequest -Uri $Url -UseBasicParsing -TimeoutSec 3
            $ready = ($r.StatusCode -eq 200)
        } catch { Start-Sleep -Seconds 2 }
    } until ($ready -or (Get-Date) -gt $deadline)
    if (-not $ready) { Stop-WithError "The page did not come up. Logs: docker compose --profile ai logs ai" }
    Write-Info 'ready'
    if (-not $NoBrowser) { Start-Process $Url }
    Write-Host ''
    Write-Host "    Chat page: $Url   (stop: Start-AI.cmd -Stop; files: $(Join-Path $Root 'workspace'))" -ForegroundColor Green
} finally {
    Pop-Location
}
