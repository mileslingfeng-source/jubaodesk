$ErrorActionPreference = "Continue"
$ExePath = "C:\Program Files\RustDesk\rustdesk.exe"

if (Test-Path $ExePath) {
    try {
        Stop-Service -Name "RustDesk" -Force -ErrorAction SilentlyContinue
        Start-Process -FilePath $ExePath -ArgumentList "--uninstall" -Wait -WindowStyle Hidden
    } catch {}
}
exit 0
