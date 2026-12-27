import { registerPlugin, type PluginListenerHandle } from '@capacitor/core';

export type AndroidHostQuality = 'auto' | 'best' | 'speed';

export interface AndroidHostStatus {
  supported: boolean;
  accessibilityEnabled: boolean;
  hosting: boolean;
  controlling: boolean;
  controllerName?: string;
}

export interface StartAndroidHostOptions {
  wsBase: string;
  deviceId: string;
  hostSecret: string;
  quality?: AndroidHostQuality;
  appVersion?: string;
}

export interface AndroidHostStateEvent {
  hosting: boolean;
  controlling: boolean;
  controllerName?: string;
  error?: string;
}

export interface JubaoDeskAndroidHostPlugin {
  getStatus(): Promise<AndroidHostStatus>;
  openAccessibilitySettings(): Promise<{ opened: boolean }>;
  startHost(options: StartAndroidHostOptions): Promise<{ ok: boolean; hosting?: boolean; message?: string }>;
  stopHost(): Promise<{ ok: boolean }>;
  addListener(
    eventName: 'hostStateChange',
    listenerFunc: (event: AndroidHostStateEvent) => void
  ): Promise<PluginListenerHandle>;
  removeAllListeners(): Promise<void>;
}

const webFallback: JubaoDeskAndroidHostPlugin = {
  async getStatus() {
    return {
      supported: false,
      accessibilityEnabled: false,
      hosting: false,
      controlling: false,
    };
  },
  async openAccessibilitySettings() {
    return { opened: false };
  },
  async startHost() {
    return { ok: false, hosting: false, message: '仅支持在 Android 原生客户端内开启本机被控' };
  },
  async stopHost() {
    return { ok: true };
  },
  async addListener() {
    return {
      async remove() {
        // noop
      },
    };
  },
  async removeAllListeners() {
    // noop
  },
};

export const JubaoDeskAndroidHost = registerPlugin<JubaoDeskAndroidHostPlugin>('JubaoDeskAndroidHost', {
  web: () => Promise.resolve(webFallback),
});
