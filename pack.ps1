# Builds a ready-to-load ZIP of the extension into dist\age-verification-bypasser.zip
# Usage:  powershell -ExecutionPolicy Bypass -File .\pack.ps1
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$dist = Join-Path $root "dist"
New-Item -ItemType Directory -Force -Path $dist | Out-Null
$zip = Join-Path $dist "age-verification-bypasser.zip"
if (Test-Path $zip) { Remove-Item $zip -Force }

# Only the files the extension needs at runtime (no .git, no test page, no dist).
$items = @("manifest.json", "background.js", "src", "vendor", "models", "README.md") |
  ForEach-Object { Join-Path $root $_ }

Compress-Archive -Path $items -DestinationPath $zip -CompressionLevel Optimal
$mb = [math]::Round((Get-Item $zip).Length / 1MB, 2)
Write-Host "Built $zip ($mb MB)"
