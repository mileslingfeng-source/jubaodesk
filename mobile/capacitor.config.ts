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
    allowMixedContent: true,
  },
  server: {
    cleartext: true,
    androidScheme: 'https',
  },
  plugins: {
    CapacitorHttp: {
      enabled: false,
    },
  },
};

export default config;
