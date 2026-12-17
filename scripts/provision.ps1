param(
    [string]$EngineInstaller = "",
    [string]$HostServer = $env:JUBAODESK_SERVER_DOMAIN,
    [string]$RelayServer = $env:JUBAODESK_SERVER_DOMAIN,
    [string]$ApiServer = $env:JUBAODESK_API_BASE,
    [string]$PublicKey = $env:JUBAODESK_SERVER_KEY
)
if (-not $HostServer) { $HostServer = "desk.example.com" }
if (-not $RelayServer) { $RelayServer = $HostServer }
if (-not $ApiServer) { $ApiServer = "https://$HostServer" }
if (-not $PublicKey) { $PublicKey = "REPLACE_WITH_YOUR_ED25519_PUBLIC_KEY" }

$ErrorActionPreference = "Continue"
$LogDir = "$env:ProgramData\JubaoDesk"
New-Item -ItemType Directory -Force -Path $LogDir | Out-Null
$LogFile = Join-Path $LogDir "install.log"

function Write-Log([string]$msg) {
    $ts = Get-Date -Format "yyyy-MM-dd HH:mm:ss"
    "[$ts] $msg" | Out-File -FilePath $LogFile -Append -Encoding UTF8
}

Write-Log "=== JubaoDesk Provisioning Start ==="
Write-Log "Host=$HostServer Relay=$RelayServer Api=$ApiServer"

# 1. Run core engine silent install if provided
if ($EngineInstaller -and (Test-Path $EngineInstaller)) {
    Write-Log "Running silent engine install: $EngineInstaller"
    Start-Process -FilePath $EngineInstaller -ArgumentList "--silent-install" -Wait -WindowStyle Hidden
}

# 2. Wait for C:\Program Files\RustDesk\rustdesk.exe to appear
$ExePath = "C:\Program Files\RustDesk\rustdesk.exe"
$waited = 0
while (-not (Test-Path $ExePath) -and $waited -lt 40) {
    Start-Sleep -Seconds 1
    $waited++
}

if (-not (Test-Path $ExePath)) {
    Write-Log "ERROR: $ExePath not found after waiting ${waited}s"
    exit 1
}
Write-Log "Core engine verified at $ExePath (waited ${waited}s)"

# 3. Build official reversed-Base64 compact JSON config string for --config
$cfgObj = [ordered]@{
    host  = $HostServer
    relay = $RelayServer
    key   = $PublicKey
    api   = $ApiServer
}
$jsonStr = ($cfgObj | ConvertTo-Json -Compress)
$b64 = [Convert]::ToBase64String([System.Text.Encoding]::UTF8.GetBytes($jsonStr)).TrimEnd('=')
$chars = $b64.ToCharArray()
[Array]::Reverse($chars)
$configStr = -join $chars

Write-Log "Applying server config via --config"
Start-Process -FilePath $ExePath -ArgumentList "--config `"$configStr`"" -Wait -WindowStyle Hidden

# 4. Belt-and-suspenders: ensure RustDesk2.toml is pre-populated for LocalService, SystemProfile, and Current User
$tomlContent = @"
rendezvous_server = '${HostServer}:21116'
nat_type = 1
serial = 0

[options]
custom-rendezvous-server = '${HostServer}'
relay-server = '${RelayServer}'
api-server = '${ApiServer}'
key = '${PublicKey}'
"@

$configDirs = @(
    "C:\Windows\ServiceProfiles\LocalService\AppData\Roaming\RustDesk\config",
    "C:\Windows\System32\config\systemprofile\AppData\Roaming\RustDesk\config",
    (Join-Path $env:APPDATA "RustDesk\config")
)

foreach ($dir in $configDirs) {
    try {
        New-Item -ItemType Directory -Force -Path $dir | Out-Null
        $tomlPath = Join-Path $dir "RustDesk2.toml"
        [System.IO.File]::WriteAllText($tomlPath, $tomlContent, (New-Object System.Text.UTF8Encoding($false)))
        Write-Log "Wrote $tomlPath"
    } catch {
        Write-Log "WARN: Failed to write ${dir}: $_"
    }
}

# 5. Ensure Windows Service is installed and running for unattended / UAC / Ctrl+Alt+Del access
Write-Log "Ensuring RustDesk Windows Service is installed & running"
Start-Process -FilePath $ExePath -ArgumentList "--install-service" -Wait -WindowStyle Hidden
Start-Sleep -Seconds 2

$svc = Get-Service -Name "RustDesk" -ErrorAction SilentlyContinue
if ($svc) {
    try {
        Set-Service -Name "RustDesk" -StartupType Automatic -ErrorAction SilentlyContinue
        Restart-Service -Name "RustDesk" -Force -ErrorAction SilentlyContinue
        Write-Log "Service RustDesk restarted successfully"
    } catch {
        Write-Log "WARN: Service restart issue: $_"
    }
} else {
    Write-Log "WARN: Service RustDesk not detected after --install-service"
}

Write-Log "=== JubaoDesk Provisioning Complete ==="
exit 0
