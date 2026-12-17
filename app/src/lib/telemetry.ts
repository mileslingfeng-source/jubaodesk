// Silent Renderer Telemetry Client (Zero user-facing exposure, forwards to Electron main)
const breadcrumbs: { timestamp: string; category: string; message: string }[] = [];

export function addBreadcrumb(category: string, message: string): void {
  try {
    breadcrumbs.push({ timestamp: new Date().toISOString(), category, message });
    if (breadcrumbs.length > 20) breadcrumbs.shift();
    window.jubaodesk?.addBreadcrumb?.(category, message);
  } catch {}
}

export function captureRendererError(err: unknown, context: Record<string, unknown> = {}): void {
  try {
    const e = err instanceof Error ? err : new Error(String(err));
    window.jubaodesk?.captureTelemetry?.({
      level: 'ERROR',
      service: 'jubaodesk-desktop-renderer',
      message: e.message || 'Renderer Error',
      error: { type: e.name || 'Error', message: e.message || '', stack: e.stack || '' },
      context,
      breadcrumbs: breadcrumbs.slice(),
    });
  } catch {}
}

export function initRendererTelemetry(): void {
  try {
    window.addEventListener('error', (ev) => {
      captureRendererError(ev.error || new Error(ev.message || 'Window error'), {
        filename: ev.filename,
        lineno: ev.lineno,
        colno: ev.colno,
      });
    });
    window.addEventListener('unhandledrejection', (ev) => {
      captureRendererError(ev.reason, { hook: 'window.unhandledrejection' });
    });
  } catch {}
}
