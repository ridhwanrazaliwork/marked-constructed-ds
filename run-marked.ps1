[CmdletBinding()]
param(
    [switch]$NoBrowser
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$url = "http://127.0.0.1:4180"
$healthUrl = "$url/api/health"

function Test-MarkedRunning {
    try {
        $response = Invoke-WebRequest -Uri $healthUrl -UseBasicParsing -TimeoutSec 2
        return $response.StatusCode -eq 200
    }
    catch {
        return $false
    }
}

if (Test-MarkedRunning) {
    Write-Host "Marked is already running at $url"
    if (-not $NoBrowser) {
        Start-Process $url
    }
    exit 0
}

$node = $null
$nodeCommand = Get-Command node -ErrorAction SilentlyContinue
if ($nodeCommand) {
    $node = $nodeCommand.Source
}

# This workspace's pre-installed Node runtime is not always on PATH.
if (-not $node) {
    $bundled = "C:\Users\ridhw\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe"
    if (Test-Path -LiteralPath $bundled) {
        $node = $bundled
    }
}

if (-not $node) {
    Write-Host "Node.js 20 or newer was not found." -ForegroundColor Red
    Write-Host "Install Node.js, or run this with the full path to node.exe."
    if ($Host.Name -eq "ConsoleHost") {
        Read-Host "Press Enter to close"
    }
    exit 1
}

Set-Location -LiteralPath $root

if (-not (Test-Path -LiteralPath (Join-Path $root ".env"))) {
    Write-Host "No .env file found. Preview mode will work without Azure; copy .env.example to .env to add it."
}

Write-Host "Starting Marked at $url ..."
Write-Host "Leave this window open while you use the app. Press Ctrl+C to stop it."

$browserJob = $null
if (-not $NoBrowser) {
    # Wait until the health endpoint answers before opening the default browser.
    $browserJob = Start-Job -ScriptBlock {
        param($checkUrl, $openUrl)
        for ($i = 0; $i -lt 60; $i++) {
            try {
                $response = Invoke-WebRequest -Uri $checkUrl -UseBasicParsing -TimeoutSec 1
                if ($response.StatusCode -eq 200) {
                    Start-Process $openUrl
                    return
                }
            }
            catch {
                Start-Sleep -Milliseconds 250
            }
        }
    } -ArgumentList $healthUrl, $url
}

try {
    & $node server.mjs
}
finally {
    if ($browserJob) {
        Remove-Job -Job $browserJob -Force -ErrorAction SilentlyContinue
    }
}
