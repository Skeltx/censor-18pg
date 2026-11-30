#Requires -Version 5.1
<#
    Builds dist/censor-18pg.xpi.
    An .xpi is just a ZIP archive with manifest.json in the root.

    Entries are written with forward slashes: AMO rejects archives that use
    backslashes as path separators (Compress-Archive does that on Windows
    PowerShell 5.1).
#>
param(
    [string]$OutDir = "dist"
)

$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem

$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$outPath = Join-Path $root $OutDir
$xpiPath = Join-Path $outPath "censor-18pg.xpi"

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

    $zip = [System.IO.Compression.ZipFile]::Open($xpiPath, [System.IO.Compression.ZipArchiveMode]::Create)
    try {
        $files = Get-ChildItem -Path $temp -Recurse -File | Sort-Object FullName
        foreach ($file in $files) {
            $relative = $file.FullName.Substring($temp.Length + 1).Replace("\", "/")
            [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile(
                $zip,
                $file.FullName,
                $relative,
                [System.IO.Compression.CompressionLevel]::Optimal
            ) | Out-Null
        }
    }
    finally {
        $zip.Dispose()
    }

    $size = (Get-Item $xpiPath).Length
    Write-Host "Built: $xpiPath ($([math]::Round($size / 1KB, 1)) KB)" -ForegroundColor Green
}
finally {
    if (Test-Path $temp) {
        Remove-Item $temp -Recurse -Force
    }
}
