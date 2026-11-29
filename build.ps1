#Requires -Version 5.1
<#
    Builds dist/censor-18pg.xpi.
    An .xpi is just a ZIP archive with manifest.json in the root.
#>
param(
    [string]$OutDir = "dist"
)

$ErrorActionPreference = "Stop"

$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$outPath = Join-Path $root $OutDir
$xpiPath = Join-Path $outPath "censor-18pg.xpi"
$zipPath = Join-Path $outPath "censor-18pg.zip"

$include = @(
    "manifest.json",
    "content.js",
    "styles.css",
    "popup",
    "icons",
    "README.md",
    "LICENSE"
)

$temp = Join-Path ([System.IO.Path]::GetTempPath()) ("censor18pg-" + [guid]::NewGuid().ToString("N"))
New-Item -ItemType Directory -Force -Path $temp | Out-Null

try {
    foreach ($item in $include) {
        $source = Join-Path $root $item
        if (-not (Test-Path $source)) {
            throw "Missing required item: $item"
        }
        Copy-Item -Path $source -Destination (Join-Path $temp $item) -Recurse -Force
    }

    New-Item -ItemType Directory -Force -Path $outPath | Out-Null
    if (Test-Path $xpiPath) {
        Remove-Item $xpiPath -Force
    }
    if (Test-Path $zipPath) {
        Remove-Item $zipPath -Force
    }

    Compress-Archive -Path (Join-Path $temp "*") -DestinationPath $zipPath -CompressionLevel Optimal
    Move-Item -Path $zipPath -Destination $xpiPath -Force

    $size = (Get-Item $xpiPath).Length
    Write-Host "Built: $xpiPath ($([math]::Round($size / 1KB, 1)) KB)" -ForegroundColor Green
}
finally {
    if (Test-Path $temp) {
        Remove-Item $temp -Recurse -Force
    }
}
