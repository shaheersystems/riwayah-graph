[CmdletBinding()]
param(
    [Parameter(Position = 0)]
    [string]$TokenPath
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path

if ([string]::IsNullOrWhiteSpace($TokenPath)) {
    if (-not [string]::IsNullOrWhiteSpace($env:HYDRADB_AUTH_TOKEN_FILE)) {
        $TokenPath = $env:HYDRADB_AUTH_TOKEN_FILE
    } else {
        $TokenPath = ".hydradb/auth-token"
    }
}

if (-not [System.IO.Path]::IsPathRooted($TokenPath)) {
    $TokenPath = Join-Path $repoRoot $TokenPath
}

$tokenDir = Split-Path -Path $TokenPath -Parent
if (-not (Test-Path -LiteralPath $tokenDir -PathType Container)) {
    New-Item -ItemType Directory -Path $tokenDir -Force | Out-Null
}

if (Test-Path -LiteralPath $TokenPath -PathType Container) {
    $entries = Get-ChildItem -LiteralPath $TokenPath -Force
    if ($entries.Count -eq 0) {
        Remove-Item -LiteralPath $TokenPath -Force
    } else {
        throw "Path '$TokenPath' is a non-empty directory. Remove it before initializing the HydraDB auth token."
    }
}

if (Test-Path -LiteralPath $TokenPath -PathType Leaf) {
    $existing = [System.IO.File]::ReadAllText($TokenPath)
    if (-not [string]::IsNullOrWhiteSpace($existing)) {
        Write-Output "HydraDB auth token already exists at $TokenPath; keeping existing token."
        exit 0
    }
}

if (-not [string]::IsNullOrWhiteSpace($env:HYDRADB_AUTH_TOKEN)) {
    $tokenValue = $env:HYDRADB_AUTH_TOKEN.Trim()
} else {
    $bytes = New-Object byte[] 32
    $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    try {
        $rng.GetBytes($bytes)
    } finally {
        $rng.Dispose()
    }
    $tokenValue = ([System.BitConverter]::ToString($bytes) -replace "-", "").ToLowerInvariant()
}

if ([string]::IsNullOrWhiteSpace($tokenValue)) {
    throw "Failed to generate a non-empty HydraDB auth token."
}

$tmpPath = Join-Path $tokenDir (".auth-token.tmp.{0}" -f $PID)
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)

try {
    [System.IO.File]::WriteAllText($tmpPath, $tokenValue, $utf8NoBom)
    Move-Item -LiteralPath $tmpPath -Destination $TokenPath -Force
} finally {
    if (Test-Path -LiteralPath $tmpPath -PathType Leaf) {
        Remove-Item -LiteralPath $tmpPath -Force
    }
}

Write-Output "Initialized HydraDB local dev auth token at $TokenPath"
