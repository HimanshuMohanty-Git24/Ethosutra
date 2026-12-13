<#
.SYNOPSIS
    Start Ethosutra: the configured universe (unless it is already running) and the Ethosutra Live dashboard.

.DESCRIPTION
    One command for the ordinary local workflow. Needs no administrator rights and never starts a second
    instance of a universe.

      1. Python environment: created with `uv sync` on first use; afterwards `uv run` keeps it current
         without removing optional extras you installed.
      2. Dashboard bundle: built from web/ only if it is missing and Node.js is available.
      3. Universe (`ethosutra experiment ensure`): started if new; resumed after an unclean exit or an
         allowance pause; left alone if it is active (run lock or live supervisor) or completed. A pause
         or stop you requested, a degraded day, a budget cap or a sign-in problem is reported, not resumed.
         The universe runs detached under its supervisor: closing this window does not stop it.
      4. Ethosutra Live on http://127.0.0.1:<Port>/ (loopback only). Ctrl+C stops the dashboard only.

.PARAMETER Config
    Experiment configuration. Default: configs/experiments/universe-a-codex.yaml.

.PARAMETER DashboardOnly
    Do not start or resume any universe; only serve the dashboard.

.PARAMETER Port
    Dashboard port on 127.0.0.1. Default: 8765.

.PARAMETER NoBrowser
    Do not open a browser.

.EXAMPLE
    .\scripts\start-ethosutra.ps1

.EXAMPLE
    .\scripts\start-ethosutra.ps1 -DashboardOnly -Port 8770
#>
[CmdletBinding()]
param(
    [string]$Config = "configs/experiments/universe-a-codex.yaml",
    [switch]$DashboardOnly,
    [int]$Port = 8765,
    [switch]$NoBrowser
)

$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root

function Write-Step([string]$Message) {
    Write-Host "==> $Message" -ForegroundColor Cyan
}

# 1. Python environment -----------------------------------------------------------------------------------
if (-not (Get-Command uv -ErrorAction SilentlyContinue)) {
    Write-Host "uv (the Python project manager) is not installed. Install it for your user account, then re-run:" -ForegroundColor Yellow
    Write-Host '    powershell -ExecutionPolicy ByPass -c "irm https://astral.sh/uv/install.ps1 | iex"'
    exit 1
}
if (-not (Test-Path (Join-Path $Root ".venv"))) {
    Write-Step "Creating the Python environment (first run)"
    uv sync
    if ($LASTEXITCODE -ne 0) { throw "uv sync failed" }
}

# 2. Dashboard bundle -------------------------------------------------------------------------------------
$bundle = Join-Path $Root "src/ethosutra/live/static/index.html"
if (-not (Test-Path $bundle)) {
    if (Get-Command npm -ErrorAction SilentlyContinue) {
        Write-Step "Building the dashboard (web/)"
        Push-Location (Join-Path $Root "web")
        try {
            npm ci --no-audit --no-fund
            if ($LASTEXITCODE -ne 0) { throw "npm ci failed" }
            npm run build
            if ($LASTEXITCODE -ne 0) { throw "npm run build failed" }
        }
        finally {
            Pop-Location
        }
    }
    else {
        Write-Warning "The dashboard bundle is missing and Node.js is not installed; only the JSON API will be served."
    }
}

# 3. Universe -------------------------------------------------------------------------------------------------
$runId = $null
if (-not $DashboardOnly) {
    if (-not (Test-Path $Config)) { throw "configuration not found: $Config" }
    Write-Step "Universe from $Config"
    $out = uv run ethosutra experiment ensure $Config
    if ($LASTEXITCODE -ne 0) { throw "ethosutra experiment ensure failed" }
    $res = ($out -join "`n") | ConvertFrom-Json
    $runId = $res.run_id
    switch ($res.action) {
        "started" { Write-Host "    started $runId (supervisor pid $($res.supervisor_pid)); log: artifacts/runs/$runId/supervisor.log" }
        "resumed" { Write-Host "    resumed $runId (supervisor pid $($res.supervisor_pid)): $($res.why)" }
        "active"  { Write-Host "    $runId is already running (pid $($res.pid)); not starting another instance" }
        default {
            Write-Host "    $runId was not resumed: $($res.status) - $($res.why)" -ForegroundColor Yellow
            if ($res.hint) { Write-Host "    to resume it: $($res.hint)  (or use Resume in the dashboard)" }
        }
    }
}

# 4. Dashboard --------------------------------------------------------------------------------------------------
$url = "http://127.0.0.1:$Port/"
if ($runId) { $url += "#/run/$runId" }
$serving = $false
try {
    $probe = Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 -Uri "http://127.0.0.1:$Port/api/runs"
    $serving = ($probe.StatusCode -eq 200)
}
catch {
    $serving = $false
}
if ($serving) {
    Write-Step "Ethosutra Live is already being served at $url"
    if (-not $NoBrowser) { Start-Process $url }
    exit 0
}

Write-Step "Ethosutra Live at $url  (Ctrl+C stops the dashboard; the universe keeps running)"
$liveArgs = @("run", "ethosutra", "live", "--port", "$Port")
if ($runId) { $liveArgs += @("--run", $runId) }
if (-not $NoBrowser) { $liveArgs += "--open" }
& uv @liveArgs
