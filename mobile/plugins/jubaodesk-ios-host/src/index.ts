import { registerPlugin, type PluginListenerHandle } from '@capacitor/core';

export type IosHostQuality = 'auto' | 'best' | 'speed';

export interface IosHostStatus {
  supported: boolean;
  broadcasting: boolean;
  controlling: boolean;
  controllerName?: string;
}

export interface PrepareIosHostOptions {
  wsBase: string;
  deviceId: string;
  hostSecret: string;
  quality?: IosHostQuality;
  appVersion?: string;
  appGroupId?: string;
}

export interface OpenBroadcastPickerOptions {
  extensionBundleId?: string;
}

export interface IosHostStateEvent {
  hosting: boolean;
  broadcasting: boolean;
  controlling: boolean;
  controllerName?: string;
  error?: string;
}

export interface IosPointerHintEvent {
  x: number;
  y: number;
  active: boolean;
}

export interface JubaoDeskIosHostPlugin {
  getStatus(options?: { appGroupId?: string }): Promise<IosHostStatus>;
  prepareHost(options: PrepareIosHostOptions): Promise<{ ok: boolean; appGroupId?: string }>;
  openBroadcastPicker(options?: OpenBroadcastPickerOptions): Promise<{ ok: boolean }>;
  stopHost(options?: { appGroupId?: string }): Promise<{ ok: boolean }>;
  addListener(
    eventName: 'hostStateChange',
    listenerFunc: (event: IosHostStateEvent) => void
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'pointerHint',
    listenerFunc: (event: IosPointerHintEvent) => void
  ): Promise<PluginListenerHandle>;
  removeAllListeners(): Promise<void>;
}

const webFallback: JubaoDeskIosHostPlugin = {
  async getStatus() {
    return {
      supported: false,
      broadcasting: false,
      controlling: false,
    };
  },
  async prepareHost() {
    return { ok: false };
  },
  async openBroadcastPicker() {
    return { ok: false };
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

export const JubaoDeskIosHost = registerPlugin<JubaoDeskIosHostPlugin>('JubaoDeskIosHost', {
  web: () => Promise.resolve(webFallback),
});
