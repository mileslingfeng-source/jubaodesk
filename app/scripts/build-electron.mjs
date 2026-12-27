import esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';

// Load optional gitignored .env.local for private production builds
const localEnvPath = path.resolve('.env.local');
const env = { ...process.env };
if (fs.existsSync(localEnvPath)) {
  for (const line of fs.readFileSync(localEnvPath, 'utf8').split(/\r?\n/)) {
    const s = line.trim();
    if (!s || s.startsWith('#') || !s.includes('=')) continue;
    const idx = s.indexOf('=');
    const k = s.slice(0, idx).trim();
    const v = s.slice(idx + 1).trim();
    if (!env[k]) env[k] = v;
  }
}

const serverDomain = env.JUBAODESK_SERVER_DOMAIN || 'desk.example.com';
const serverHost = env.JUBAODESK_SERVER_HOST || serverDomain;
const serverPubKey = env.JUBAODESK_SERVER_KEY || 'REPLACE_WITH_YOUR_ED25519_PUBLIC_KEY';
const apiBase = env.JUBAODESK_API_BASE || `https://${serverDomain}`;
const buildSha = env.BUILD_SHA || `desktop-${Date.now().toString(36)}`;

await esbuild.build({
  entryPoints: ['electron/main.ts', 'electron/preload.ts', 'electron/webrtc-preload.ts'],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  outdir: 'dist-electron',
  outExtension: { '.js': '.cjs' },
  external: ['electron', 'koffi'],
  sourcemap: false,
  minify: true,
  drop: ['console', 'debugger'],
  legalComments: 'none',
  target: 'node20',
  define: {
    __JUBAODESK_HOST__: JSON.stringify(serverHost),
    __JUBAODESK_DOMAIN__: JSON.stringify(serverDomain),
    __JUBAODESK_PUBKEY__: JSON.stringify(serverPubKey),
    __JUBAODESK_API__: JSON.stringify(apiBase),
    __BUILD_SHA__: JSON.stringify(buildSha),
  },
});

fs.copyFileSync(
  path.resolve('electron/webrtc-host.html'),
  path.resolve('dist-electron/webrtc-host.html')
);

console.log('Built Electron main, preload & WebRTC media host bundles.');
