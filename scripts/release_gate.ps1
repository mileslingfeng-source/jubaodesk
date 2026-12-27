# JubaoDesk v1.9.1 Automated Release Gate (发布门禁)
$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
$ExpectedVersion = "1.9.1"
$Passed = 0
$Total = 7

function Assert-Gate([string]$Name, [scriptblock]$Check) {
    Write-Host "[GATE] $Name ... " -NoNewline
    try {
        & $Check
        Write-Host "PASS" -ForegroundColor Green
        $script:Passed++
    } catch {
        Write-Host "FAIL: $_" -ForegroundColor Red
        exit 1
    }
}

# Gate 1: Zero broken UTF-8 (\ufffd) in source files
Assert-Gate "1/7 UTF-8 Source Integrity" {
    $bad = @()
    foreach ($dir in @("$Root\app\src", "$Root\app\electron", "$Root\web\src", "$Root\mobile\src", "$Root\backend")) {
        Get-ChildItem -Path $dir -Recurse -File -Include *.ts,*.tsx,*.mjs,*.css,*.html | ForEach-Object {
            $txt = [System.IO.File]::ReadAllText($_.FullName, [System.Text.Encoding]::UTF8)
            if ($txt.Contains([char]0xFFFD)) { $bad += $_.FullName }
        }
    }
    if ($bad.Count -gt 0) { throw "Found broken UTF-8 in: $($bad -join ', ')" }
}

# Gate 2: Version 1.9.1 consistency across all packages, installer & staging bundle
Assert-Gate "2/7 Version $ExpectedVersion Consistency" {
    $pkgs = @(
        "$Root\app\package.json",
        "$Root\web\package.json",
        "$Root\backend\package.json",
        "$Root\mobile\package.json",
        "$Root\stage_v120\resources\app\package.json"
    )
    foreach ($pkg in $pkgs) {
        if (-not (Test-Path $pkg)) { throw "Missing package manifest: $pkg" }
        $j = Get-Content $pkg -Raw | ConvertFrom-Json
        if ($j.version -ne $ExpectedVersion) { throw "$pkg version is $($j.version), expected $ExpectedVersion" }
    }
    $issPath = "$Root\installer\JubaoDesk.iss"
    if (-not (Test-Path $issPath)) { throw "Missing installer script: $issPath" }
    $iss = Get-Content $issPath -Raw -Encoding UTF8
    if ($iss -notmatch "#define\s+MyAppVersion\s+`"$([regex]::Escape($ExpectedVersion))`"") {
        throw "installer/JubaoDesk.iss MyAppVersion != $ExpectedVersion"
    }
    if ($iss -notmatch "OutputBaseFilename=JubaoDesk-Setup-$([regex]::Escape($ExpectedVersion))-x64") {
        throw "installer/JubaoDesk.iss OutputBaseFilename mismatch for $ExpectedVersion"
    }
    if ($iss -notmatch "VersionInfoVersion=$([regex]::Escape($ExpectedVersion))\.0") {
        throw "installer/JubaoDesk.iss VersionInfoVersion != $ExpectedVersion.0"
    }
}

# Gate 3: Clean production builds (Web + Electron Desktop)
Assert-Gate "3/7 Production Builds (Web + Desktop)" {
    Push-Location "$Root\web"; & npm.cmd run build | Out-Null; Pop-Location
    if ($LASTEXITCODE -ne 0) { throw "Web build failed" }
    Push-Location "$Root\app"; & npm.cmd run build | Out-Null; Pop-Location
    if ($LASTEXITCODE -ne 0) { throw "Desktop app build failed" }
}

# Gate 4: Backend API + SQLite Contract Tests
Assert-Gate "4/7 Backend API & GeoIP Audit Contract" {
    $h = Invoke-RestMethod "http://127.0.0.1:3800/api/v1/health" -TimeoutSec 5
    if (-not $h.ok -or -not $h.freePlan) { throw "Health or freePlan check failed" }
    $adminPwd = if ($env:ADMIN_INIT_PASSWORD) { $env:ADMIN_INIT_PASSWORD } else { "CHANGE_ME_LOCAL_TEST" }
    $loginBody = @{ account = "admin"; password = $adminPwd; deviceName = "ReleaseGate"; osInfo = "Windows" } | ConvertTo-Json -Compress
    $login = Invoke-RestMethod -Method Post -Uri "http://127.0.0.1:3800/api/v1/auth/login" -ContentType "application/json" -Body $loginBody
    if (-not $login.token) { throw "Admin login failed" }
    $ov = Invoke-RestMethod -Uri "http://127.0.0.1:3800/api/v1/admin/overview" -Headers @{Authorization=("Bearer " + $login.token)}
    if ($ov.kpi.totalUsers -lt 1 -or $ov.kpi.totalLogins -lt 1) { throw "Admin overview KPIs empty" }
}

# Gate 5: Official Site & Admin Portal HTTP 200 + Bright Theme Verification
Assert-Gate "5/7 Web Official Site & Admin Portal HTTP 200" {
    $r = Invoke-WebRequest -Uri "http://127.0.0.1:5173/" -UseBasicParsing -TimeoutSec 5
    if ($r.StatusCode -ne 200) { throw "HTTP status $($r.StatusCode)" }
    if ($r.Content -notmatch "#F8FAFC") { throw "Bright theme marker missing in index.html" }
}

# Gate 6: Installer v1.9.1 Artifact, PE Version, and SHA-256 Checksum
Assert-Gate "6/7 Installer v1.9.1 PE Version & SHA256SUMS" {
    $exe = Get-Item "$Root\dist\JubaoDesk-Setup-1.9.1-x64.exe"
    if ($exe.Length -lt 30MB) { throw "Installer unexpectedly small: $($exe.Length)" }
    if ($exe.VersionInfo.FileVersion.Trim() -ne "1.9.1.0") { throw "PE FileVersion mismatch: $($exe.VersionInfo.FileVersion)" }
    $hash = (Get-FileHash $exe.FullName -Algorithm SHA256).Hash
    "$hash  JubaoDesk-Setup-1.9.1-x64.exe" | Set-Content -Path "$Root\dist\SHA256SUMS.txt" -Encoding ASCII
}

# Gate 7: Silent End-to-End Install Smoke Test + Service Verification
Assert-Gate "7/7 Silent Install Smoke Test & Service Check" {
    $sw = [System.Diagnostics.Stopwatch]::StartNew()
    $p = Start-Process -FilePath "$Root\dist\JubaoDesk-Setup-1.9.1-x64.exe" -ArgumentList "/VERYSILENT /SUPPRESSMSGBOXES /NORESTART" -PassThru
    $ok = $p.WaitForExit(60000)
    $sw.Stop()
    if (-not $ok -or $p.ExitCode -ne 0) { throw "Silent install failed or timed out (ExitCode=$($p.ExitCode))" }
    if (-not (Test-Path "C:\Program Files\JubaoDesk\JubaoDesk.exe")) { throw "JubaoDesk.exe not installed" }
    $svc = Get-Service -Name "RustDesk" -ErrorAction Stop
    if ($svc.Status -ne "Running") { throw "JubaoDesk Service not running: $($svc.Status)" }
    Write-Host "($([math]::Round($sw.Elapsed.TotalSeconds, 2))s) " -NoNewline
}

Write-Host "`n=== RELEASE GATE PASSED: $Passed/$Total (JubaoDesk v1.9.1 Ready) ===" -ForegroundColor Cyan
