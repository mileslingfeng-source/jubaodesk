import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.jubaodesk.mobile',
  appName: 'JubaoDesk',
  webDir: 'dist',
  ios: {
    contentInset: 'never',
    backgroundColor: '#F3F6FB',
    allowsLinkPreview: false,
  },
  android: {
    backgroundColor: '#F3F6FB',
    allowMixedContent: false,
  },
  server: {
    cleartext: false,
    androidScheme: 'https',
  },
  plugins: {
    CapacitorHttp: {
      enabled: false,
    },
  },
};

export default config;
