param(
    [Parameter(Mandatory = $true)]
    [ValidatePattern('^\d+\.\d+\.\d+$')]
    [string]$Version
)

$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $PSScriptRoot
$AppPkgPath = Join-Path $Root "app\package.json"
if (-not (Test-Path $AppPkgPath)) {
    throw "Cannot locate $AppPkgPath to determine current version."
}
$OldVersion = (Get-Content $AppPkgPath -Raw -Encoding UTF8 | ConvertFrom-Json).version
if ($OldVersion -notmatch '^\d+\.\d+\.\d+$') {
    throw "Unexpected current version in app/package.json: $OldVersion"
}
if ($OldVersion -eq $Version) {
    Write-Host "Current version is already v$Version; no replacement needed."
    exit 0
}
$OldEsc = [regex]::Escape($OldVersion)
Write-Host "Bumping JubaoDesk version: v$OldVersion -> v$Version"

$Files = @(
    "app\package.json",
    "web\package.json",
    "backend\package.json",
    "mobile\package.json",
    "mobile\src\lib\api.ts",
    "installer\JubaoDesk.iss",
    "backend\server.mjs",
    "backend\analytics-db.mjs",
    "backend\telemetry-core.mjs",
    "backend\telemetry.test.mjs",
    "app\electron\engine.ts",
    "app\electron\main.ts",
    "app\electron\telemetry.ts",
    "app\src\App.tsx",
    "web\src\App.tsx",
    "web\src\components\SiteHeader.tsx",
    "web\src\components\SiteFooter.tsx",
    "web\src\components\SiteShowcase.tsx",
    "web\src\components\SiteExtras.tsx",
    "web\src\components\AdminLogin.tsx",
    "web\src\pages\OfficialSite.tsx",
    "web\src\pages\AdminPortal.tsx",
    "web\src\lib\telemetry.ts",
    "scripts\release_gate.ps1",
    "README.md"
)

$Utf8NoBom = New-Object System.Text.UTF8Encoding($false)
$Updated = 0

foreach ($rel in $Files) {
    $full = Join-Path $Root $rel
    if (-not (Test-Path $full)) { continue }
    $orig = [System.IO.File]::ReadAllText($full, $Utf8NoBom)
    $next = $orig
    # Replace exact current version (supports 1.x.y, 2.x.y, etc. without touching 3rd-party dependency versions)
    $next = [regex]::Replace($next, "(?<!\d)$OldEsc\.0(?!\d)", "$Version.0")
    $next = [regex]::Replace($next, "(?<!\d)$OldEsc(?!\d)", $Version)
    if ($next -ne $orig) {
        [System.IO.File]::WriteAllText($full, $next, $Utf8NoBom)
        Write-Host "BUMPED: $rel ($OldVersion -> $Version)"
        $Updated++
    }
}

Write-Host "TOTAL_FILES_BUMPED: $Updated (Target Version: v$Version)"
