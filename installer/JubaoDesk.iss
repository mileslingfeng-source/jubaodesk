; JubaoDesk Pro Remote Control v1.8.2 - Standalone Windows x64 Installer (Inno Setup 6)
#define MyAppName "JubaoDesk 远程控制"
#define MyAppEnName "JubaoDesk"
#define MyAppVersion "1.8.2"
#define MyAppPublisher "JubaoDesk"

[Setup]
AppId={{8D6B2A1E-5F4C-4B9E-9A73-2C1E8F4D9B01}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppVerName={#MyAppName} {#MyAppVersion}
AppPublisher={#MyAppPublisher}
DefaultDirName={autopf}\{#MyAppEnName}
DefaultGroupName={#MyAppName}
DisableProgramGroupPage=yes
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
PrivilegesRequired=admin
OutputDir=..\dist
OutputBaseFilename=JubaoDesk-Setup-1.8.2-x64
SetupIconFile=..\assets\jubaodesk.ico
UninstallDisplayIcon={app}\jubaodesk.ico
WizardStyle=modern
WizardImageFile=..\assets\wizard-side.bmp
WizardSmallImageFile=..\assets\wizard-small.bmp
Compression=lzma2/fast
SolidCompression=no
CloseApplications=yes
RestartApplications=no
VersionInfoVersion=1.8.2.0
VersionInfoCompany={#MyAppPublisher}
VersionInfoDescription=JubaoDesk 远程控制桌面客户端安装程序 v1.8.2 (x64)
VersionInfoProductName={#MyAppName}
VersionInfoProductVersion={#MyAppVersion}

[Languages]
Name: "chinesesimplified"; MessagesFile: "compiler:Default.isl"

[Messages]
SetupWindowTitle=安装 - %1
WelcomeLabel1=欢迎使用 [name] 安装向导
WelcomeLabel2=本向导将在您的计算机上安装 [name/ver]。%n%n安装程序将部署 JubaoDesk 独立桌面客户端与系统级远控核心，开箱即用、永久免费。%n%n点击「下一步」继续安装。
ButtonBack=< 上一步(&B)
ButtonNext=下一步(&N) >
ButtonInstall=立即安装(&I)
ButtonCancel=取消
ButtonFinish=完成(&F)
ButtonBrowse=浏览(&R)...
WizardSelectDir=选择目标安装位置
SelectDirLabel3=安装程序将把 [name] 安装到以下文件夹中。
SelectDirBrowseLabel=点击「下一步」继续；如需选择其他目录，请点击「浏览」。
WizardSelectTasks=选择附加任务
SelectTasksLabel2=选择安装 [name] 时需要执行的附加任务，然后点击「下一步」。
WizardReady=准备就绪，开始安装
ReadyLabel1=安装程序已准备好在您的计算机上安装 [name]。
ReadyLabel2a=点击「立即安装」继续，或点击「上一步」查看或修改设置。
WizardInstalling=正在安装
InstallingLabel=正在安装 [name]，请稍候...
FinishedHeadingLabel=已完成 [name] 安装
FinishedLabelNoIcons=[name] 已成功安装您的计算机上。
FinishedLabel=[name] 已成功安装在您的计算机上。可通过桌面或开始菜单快捷方式随时启动。
ClickFinish=点击「完成」退出安装向导。
ExitSetupTitle=退出安装
ExitSetupMessage=安装尚未完成。如果现在退出，程序将不会被安装。%n%n确定要退出安装吗？
ConfirmUninstall=确定要彻底卸载 %1 及其后台远控服务吗？
UninstalledAll=%1 已从您的计算机中成功移除。

[Tasks]
Name: "desktopicon"; Description: "创建桌面快捷方式"; GroupDescription: "附加任务:"

[Files]
Source: "..\assets\jubaodesk.ico"; DestDir: "{app}"; Flags: ignoreversion
; Complete standalone JubaoDesk v1.8.2 Desktop App + Embedded Remote Engine
Source: "..\stage_v120\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs
; Silent transport + password-approval config
Source: "..\payload_config\RustDesk2.toml"; DestDir: "{win}\ServiceProfiles\LocalService\AppData\Roaming\RustDesk\config"; Flags: ignoreversion
Source: "..\payload_config\RustDesk2.toml"; DestDir: "{sys}\config\systemprofile\AppData\Roaming\RustDesk\config"; Flags: ignoreversion

[InstallDelete]
; Clean up any legacy or stray third-party shortcuts so only one clean JubaoDesk shortcut exists
Type: files; Name: "{autodesktop}\RustDesk.lnk"
Type: files; Name: "{userdesktop}\RustDesk.lnk"
Type: filesandordirs; Name: "{autoprograms}\RustDesk"
Type: filesandordirs; Name: "{userprograms}\RustDesk"

[Icons]
Name: "{autodesktop}\{#MyAppName}"; Filename: "{app}\JubaoDesk.exe"; IconFilename: "{app}\jubaodesk.ico"; Tasks: desktopicon; Comment: "JubaoDesk 远程控制 v1.8.2"
Name: "{group}\{#MyAppName}"; Filename: "{app}\JubaoDesk.exe"; IconFilename: "{app}\jubaodesk.ico"; Comment: "JubaoDesk 远程控制 v1.8.2"
Name: "{group}\卸载 {#MyAppName}"; Filename: "{uninstallexe}"

[Run]
; Ensure standard engine junction C:\Program Files\RustDesk -> {app}\resources\engine so native --password & installed-mode checks always succeed
Filename: "{cmd}"; Parameters: "/c rmdir ""{autopf}\RustDesk"" 2>nul & mklink /J ""{autopf}\RustDesk"" ""{app}\resources\engine"""; Flags: runhidden waituntilterminated; StatusMsg: "正在初始化远控引擎路径..."
Filename: "{sys}\sc.exe"; Parameters: "stop RustDesk"; Flags: runhidden waituntilterminated; StatusMsg: "正在配置后台远程控制服务..."
Filename: "{sys}\sc.exe"; Parameters: "delete RustDesk"; Flags: runhidden waituntilterminated; StatusMsg: "正在配置后台远程控制服务..."
Filename: "{sys}\sc.exe"; Parameters: "create RustDesk binPath= ""\""{autopf}\RustDesk\rustdesk.exe\"" --service"" start= auto DisplayName= ""JubaoDesk Service"""; Flags: runhidden waituntilterminated; StatusMsg: "正在注册后台远程控制服务..."
Filename: "{sys}\sc.exe"; Parameters: "description RustDesk ""JubaoDesk 远程控制后台服务 v1.8.2"""; Flags: runhidden waituntilterminated; StatusMsg: "正在注册后台远程控制服务..."
Filename: "{sys}\sc.exe"; Parameters: "start RustDesk"; Flags: runhidden waituntilterminated; StatusMsg: "正在启动远程控制后台服务..."
Filename: "{app}\JubaoDesk.exe"; Description: "立即启动 {#MyAppName}"; Flags: nowait postinstall skipifsilent

[UninstallRun]
Filename: "{sys}\sc.exe"; Parameters: "stop RustDesk"; Flags: runhidden waituntilterminated; RunOnceId: "StopJubaoSvc"
Filename: "{sys}\sc.exe"; Parameters: "delete RustDesk"; Flags: runhidden waituntilterminated; RunOnceId: "DelJubaoSvc"
Filename: "{sys}\taskkill.exe"; Parameters: "/F /IM JubaoDesk.exe /T"; Flags: runhidden waituntilterminated; RunOnceId: "KillJubaoUI"
Filename: "{sys}\taskkill.exe"; Parameters: "/F /IM rustdesk.exe /T"; Flags: runhidden waituntilterminated; RunOnceId: "KillJubaoEngine"
Filename: "{cmd}"; Parameters: "/c rmdir ""{autopf}\RustDesk"" 2>nul"; Flags: runhidden waituntilterminated; RunOnceId: "DelEngineJunction"

[Code]
function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  ResultCode: Integer;
begin
  Result := '';
  Exec(ExpandConstant('{sys}\sc.exe'), 'stop RustDesk', '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
  Exec(ExpandConstant('{sys}\taskkill.exe'), '/F /IM JubaoDesk.exe /T', '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
  Exec(ExpandConstant('{sys}\taskkill.exe'), '/F /IM rustdesk.exe /T', '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
  Sleep(500);
end;
