import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('jbRtc', {
  onCommand: (cb: (payload: Record<string, unknown>) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: Record<string, unknown>) => cb(payload);
    ipcRenderer.on('webrtc:cmd', handler);
    return () => ipcRenderer.removeListener('webrtc:cmd', handler);
  },
  sendSignal: (payload: Record<string, unknown>) => {
    ipcRenderer.send('webrtc:signal', payload);
  },
  sendState: (state: string, detail?: string) => {
    ipcRenderer.send('webrtc:state', { state, detail });
  },
  sendInput: (msg: Record<string, unknown>) => {
    ipcRenderer.send('webrtc:input', msg);
  },
});
