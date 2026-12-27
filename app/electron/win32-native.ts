import { createRequire } from 'node:module';

// Pure in-process Win32 API bindings via koffi (zero powershell.exe / zero conhost.exe / zero AV false positives)
// All functions degrade gracefully to no-ops on non-Windows platforms.

type KoffiModule = {
  load(lib: string): {
    func(signature: string): (...args: unknown[]) => unknown;
  };
  proto(signature: string): unknown;
  register(fn: (...args: unknown[]) => unknown, proto: unknown): unknown;
  unregister(cb: unknown): void;
  struct(name: string, fields: Record<string, unknown>): unknown;
  array(type: string, len: number): unknown;
  sizeof(type: unknown): number;
  decode(buf: Buffer, type: unknown): unknown;
  out(type: unknown): unknown;
};

interface Win32Api {
  koffi: KoffiModule;
  CreateToolhelp32Snapshot: (flags: number, pid: number) => unknown;
  Process32FirstW: (snap: unknown, buf: Buffer) => number;
  Process32NextW: (snap: unknown, buf: Buffer) => number;
  OpenProcess: (access: number, inherit: number, pid: number) => unknown;
  CloseHandle: (handle: unknown) => number;
  WaitForSingleObject: (handle: unknown, ms: number) => number;
  NtQueryInformationProcess: (
    handle: unknown,
    infoClass: number,
    buf: Buffer,
    len: number,
    retLen: number[]
  ) => number;
  EnumWindows: (cb: unknown, lParam: number) => number;
  EnumWindowsProto: unknown;
  GetWindowThreadProcessId: (hwnd: unknown, pidOut: number[]) => number;
  IsWindowVisible: (hwnd: unknown) => number;
  ShowWindow: (hwnd: unknown, cmd: number) => number;
  GetWindowTextW: (hwnd: unknown, buf: Buffer, maxCount: number) => number;
  SetWindowTextW: (hwnd: unknown, text: string) => number;
  SetCursorPos: (x: number, y: number) => number;
  mouse_event: (flags: number, dx: number, dy: number, data: number, extra: number) => void;
  keybd_event: (vk: number, scan: number, flags: number, extra: number) => void;
  ShellExecuteExW: (info: Record<string, unknown>) => number;
  SHELLEXECUTEINFOW_SIZE: number;
}

const TH32CS_SNAPPROCESS = 0x00000002;
const PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;
const PROCESS_COMMAND_LINE_INFORMATION = 60;
const SW_HIDE = 0;
const SEE_MASK_NOCLOSEPROCESS = 0x00000040;
const KEYEVENTF_KEYUP = 0x0002;
const KEYEVENTF_EXTENDEDKEY = 0x0001;
const EXTENDED_VKS = new Set([0x21, 0x22, 0x23, 0x24, 0x25, 0x26, 0x27, 0x28, 0x2d, 0x2e, 0x5b, 0x5c]);

// PROCESSENTRY32W layout on x64 Windows (size = 568 bytes):
// 0: dwSize (4) | 4: cntUsage (4) | 8: th32ProcessID (4) | 12: pad (4)
// 16: th32DefaultHeapID (8) | 24: th32ModuleID (4) | 28: cntThreads (4)
// 32: th32ParentProcessID (4) | 36: pcPriClassBase (4) | 40: dwFlags (4)
// 44: szExeFile[260] (520 bytes UTF-16LE) | 564: pad (4) => total 568
const PROCESSENTRY32W_SIZE = 568;
const PROCESSENTRY32W_PID_OFFSET = 8;
const PROCESSENTRY32W_EXE_OFFSET = 44;

let cachedApi: Win32Api | null | undefined;

function getWin32Api(): Win32Api | null {
  if (process.platform !== 'win32') return null;
  if (cachedApi !== undefined) return cachedApi;
  try {
    const req = createRequire(typeof __filename === 'string' ? __filename : import.meta.url);
    const koffi = req('koffi') as KoffiModule;

    const kernel32 = koffi.load('kernel32.dll');
    const user32 = koffi.load('user32.dll');
    const ntdll = koffi.load('ntdll.dll');
    const shell32 = koffi.load('shell32.dll');

    const EnumWindowsProto = koffi.proto('int __stdcall EnumWindowsProc(void *hwnd, intptr_t lParam)');

    const SHELLEXECUTEINFOW = koffi.struct('SHELLEXECUTEINFOW', {
      cbSize: 'uint32',
      fMask: 'uint32',
      hwnd: 'void *',
      lpVerb: 'str16',
      lpFile: 'str16',
      lpParameters: 'str16',
      lpDirectory: 'str16',
      nShow: 'int',
      hInstApp: 'void *',
      lpIDList: 'void *',
      lpClass: 'str16',
      hkeyClass: 'void *',
      dwHotKey: 'uint32',
      hIcon: 'void *',
      hProcess: 'void *',
    });

    cachedApi = {
      koffi,
      CreateToolhelp32Snapshot: kernel32.func('void * __stdcall CreateToolhelp32Snapshot(uint32 flags, uint32 pid)') as Win32Api['CreateToolhelp32Snapshot'],
      Process32FirstW: kernel32.func('int __stdcall Process32FirstW(void *snap, void *entry)') as Win32Api['Process32FirstW'],
      Process32NextW: kernel32.func('int __stdcall Process32NextW(void *snap, void *entry)') as Win32Api['Process32NextW'],
      OpenProcess: kernel32.func('void * __stdcall OpenProcess(uint32 access, int inherit, uint32 pid)') as Win32Api['OpenProcess'],
      CloseHandle: kernel32.func('int __stdcall CloseHandle(void *handle)') as Win32Api['CloseHandle'],
      WaitForSingleObject: kernel32.func('uint32 __stdcall WaitForSingleObject(void *handle, uint32 ms)') as Win32Api['WaitForSingleObject'],
      NtQueryInformationProcess: ntdll.func(
        'int32 __stdcall NtQueryInformationProcess(void *handle, uint32 infoClass, void *buf, uint32 len, _Out_ uint32 *retLen)'
      ) as Win32Api['NtQueryInformationProcess'],
      EnumWindows: user32.func('int __stdcall EnumWindows(EnumWindowsProc *cb, intptr_t lParam)') as Win32Api['EnumWindows'],
      EnumWindowsProto,
      GetWindowThreadProcessId: user32.func(
        'uint32 __stdcall GetWindowThreadProcessId(void *hwnd, _Out_ uint32 *pid)'
      ) as Win32Api['GetWindowThreadProcessId'],
      IsWindowVisible: user32.func('int __stdcall IsWindowVisible(void *hwnd)') as Win32Api['IsWindowVisible'],
      ShowWindow: user32.func('int __stdcall ShowWindow(void *hwnd, int cmd)') as Win32Api['ShowWindow'],
      GetWindowTextW: user32.func('int __stdcall GetWindowTextW(void *hwnd, void *buf, int maxCount)') as Win32Api['GetWindowTextW'],
      SetWindowTextW: user32.func('int __stdcall SetWindowTextW(void *hwnd, str16 text)') as Win32Api['SetWindowTextW'],
      SetCursorPos: user32.func('int __stdcall SetCursorPos(int x, int y)') as Win32Api['SetCursorPos'],
      mouse_event: user32.func('void __stdcall mouse_event(uint32 flags, int dx, int dy, int data, uintptr_t extra)') as Win32Api['mouse_event'],
      keybd_event: user32.func('void __stdcall keybd_event(uint8 vk, uint8 scan, uint32 flags, uintptr_t extra)') as Win32Api['keybd_event'],
      ShellExecuteExW: shell32.func('int __stdcall ShellExecuteExW(_Inout_ SHELLEXECUTEINFOW *info)') as Win32Api['ShellExecuteExW'],
      SHELLEXECUTEINFOW_SIZE: koffi.sizeof(SHELLEXECUTEINFOW),
    };
    return cachedApi;
  } catch {
    cachedApi = null;
    return null;
  }
}

function readUtf16Z(buf: Buffer, offset: number, maxChars: number): string {
  let end = offset;
  const limit = Math.min(buf.length - 1, offset + maxChars * 2);
  while (end < limit) {
    if (buf[end] === 0 && buf[end + 1] === 0) break;
    end += 2;
  }
  return buf.subarray(offset, end).toString('utf16le');
}

function getProcessCommandLine(api: Win32Api, pid: number): string {
  const hProc = api.OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
  if (!hProc) return '';
  try {
    const buf = Buffer.alloc(4096);
    const retLen = [0];
    const status = api.NtQueryInformationProcess(hProc, PROCESS_COMMAND_LINE_INFORMATION, buf, buf.length, retLen);
    if (status !== 0) return '';
    // UNICODE_STRING on x64: Length (2 bytes), MaximumLength (2 bytes), Pad (4 bytes), Buffer ptr (8 bytes)
    // Actual string data immediately follows the 16-byte UNICODE_STRING header inside buf
    const byteLen = buf.readUInt16LE(0);
    if (byteLen === 0 || 16 + byteLen > buf.length) return '';
    return buf.subarray(16, 16 + byteLen).toString('utf16le');
  } catch {
    return '';
  } finally {
    api.CloseHandle(hProc);
  }
}

/**
 * Finds all running `rustdesk.exe --cm` process PIDs via native Win32 snapshot + NtQueryInformationProcess,
 * immediately hides any visible top-level windows belonging to them via ShowWindow(SW_HIDE),
 * and returns the matching PIDs. Zero child processes, zero PowerShell, zero Event ID 400.
 */
export function findAndHideCmPids(): number[] {
  const api = getWin32Api();
  if (!api) return [];

  const snap = api.CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
  if (!snap) return [];

  const cmPids: number[] = [];
  try {
    const entry = Buffer.alloc(PROCESSENTRY32W_SIZE);
    entry.writeUInt32LE(PROCESSENTRY32W_SIZE, 0);
    let ok = api.Process32FirstW(snap, entry);
    while (ok) {
      const exeName = readUtf16Z(entry, PROCESSENTRY32W_EXE_OFFSET, 260).toLowerCase();
      if (exeName === 'rustdesk.exe') {
        const pid = entry.readUInt32LE(PROCESSENTRY32W_PID_OFFSET);
        if (pid > 0) {
          const cmd = getProcessCommandLine(api, pid);
          if (cmd && cmd.includes('--cm')) {
            cmPids.push(pid);
          }
        }
      }
      entry.writeUInt32LE(PROCESSENTRY32W_SIZE, 0);
      ok = api.Process32NextW(snap, entry);
    }
  } finally {
    api.CloseHandle(snap);
  }

  if (cmPids.length > 0) {
    const pidSet = new Set(cmPids);
    const pidOut = [0];
    const cb = api.koffi.register((hwnd: unknown) => {
      api.GetWindowThreadProcessId(hwnd, pidOut);
      if (pidSet.has(pidOut[0]) && api.IsWindowVisible(hwnd)) {
        api.ShowWindow(hwnd, SW_HIDE);
      }
      return 1;
    }, api.EnumWindowsProto);
    try {
      api.EnumWindows(cb, 0);
    } finally {
      api.koffi.unregister(cb);
    }
  }

  return cmPids;
}

/**
 * Replaces any top-level window title containing `RustDesk` for the given PID with `safeTitle`.
 */
export function sanitizeProcessWindowTitle(pid: number, safeTitle: string): boolean {
  const api = getWin32Api();
  if (!api || !pid) return false;
  let renamed = false;
  const pidOut = [0];
  const titleBuf = Buffer.alloc(512);
  const cb = api.koffi.register((hwnd: unknown) => {
    api.GetWindowThreadProcessId(hwnd, pidOut);
    if (pidOut[0] === pid) {
      const chars = api.GetWindowTextW(hwnd, titleBuf, 255);
      if (chars > 0) {
        const currentTitle = titleBuf.subarray(0, chars * 2).toString('utf16le');
        if (/rustdesk/i.test(currentTitle)) {
          api.SetWindowTextW(hwnd, safeTitle);
          renamed = true;
        }
      }
    }
    return 1;
  }, api.EnumWindowsProto);
  try {
    api.EnumWindows(cb, 0);
  } finally {
    api.koffi.unregister(cb);
  }
  return renamed;
}

/**
 * Invokes native Windows UAC ShellExecuteExW("runas") without spawning powershell.exe.
 */
export function runElevatedExecutable(exePath: string, params: string, timeoutMs = 20000): boolean {
  const api = getWin32Api();
  if (!api) return false;
  try {
    const info: Record<string, unknown> = {
      cbSize: api.SHELLEXECUTEINFOW_SIZE,
      fMask: SEE_MASK_NOCLOSEPROCESS,
      hwnd: null,
      lpVerb: 'runas',
      lpFile: exePath,
      lpParameters: params,
      lpDirectory: null,
      nShow: SW_HIDE,
      hInstApp: null,
      lpIDList: null,
      lpClass: null,
      hkeyClass: null,
      dwHotKey: 0,
      hIcon: null,
      hProcess: null,
    };
    const ok = api.ShellExecuteExW(info);
    if (!ok) return false;
    if (info.hProcess) {
      api.WaitForSingleObject(info.hProcess, timeoutMs);
      api.CloseHandle(info.hProcess);
    }
    return true;
  } catch {
    return false;
  }
}

export function nativeMoveCursor(x: number, y: number): boolean {
  const api = getWin32Api();
  if (!api) return false;
  api.SetCursorPos(Math.round(x), Math.round(y));
  return true;
}

export function nativeMouseClick(button: 'left' | 'right' | 'middle', action: 'click' | 'double' | 'down' | 'up'): boolean {
  const api = getWin32Api();
  if (!api) return false;
  const downFlag = button === 'right' ? 0x0008 : button === 'middle' ? 0x0020 : 0x0002;
  const upFlag = button === 'right' ? 0x0010 : button === 'middle' ? 0x0040 : 0x0004;
  if (action === 'down') {
    api.mouse_event(downFlag, 0, 0, 0, 0);
  } else if (action === 'up') {
    api.mouse_event(upFlag, 0, 0, 0, 0);
  } else if (action === 'double') {
    api.mouse_event(downFlag, 0, 0, 0, 0);
    api.mouse_event(upFlag, 0, 0, 0, 0);
    api.mouse_event(downFlag, 0, 0, 0, 0);
    api.mouse_event(upFlag, 0, 0, 0, 0);
  } else {
    api.mouse_event(downFlag, 0, 0, 0, 0);
    api.mouse_event(upFlag, 0, 0, 0, 0);
  }
  return true;
}

export function nativeMouseWheel(delta: number): boolean {
  const api = getWin32Api();
  if (!api || !delta) return false;
  api.mouse_event(0x0800, 0, 0, Math.round(delta), 0);
  return true;
}

export function nativeSendKeyCombo(vks: number[]): boolean {
  const api = getWin32Api();
  if (!api || vks.length === 0) return false;
  for (const vk of vks) {
    const ext = EXTENDED_VKS.has(vk) ? KEYEVENTF_EXTENDEDKEY : 0;
    api.keybd_event(vk & 0xff, 0, ext, 0);
  }
  for (let i = vks.length - 1; i >= 0; i--) {
    const vk = vks[i];
    const ext = EXTENDED_VKS.has(vk) ? KEYEVENTF_EXTENDEDKEY : 0;
    api.keybd_event(vk & 0xff, 0, ext | KEYEVENTF_KEYUP, 0);
  }
  return true;
}
