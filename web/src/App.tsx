import React, { Suspense, useEffect, useState, useCallback } from 'react';
import { OfficialSite } from './pages/OfficialSite';
import { AboutPage, ContactPage, TermsPage, PrivacyPage } from './pages/SubPages';
import { AuthPage } from './pages/AuthPage';
import { SiteHeader } from './components/SiteHeader';
import { SiteFooter } from './components/SiteFooter';
import { DownloadDrawer, ProgressToast, type BagItem } from './components/SiteExtras';

// Lazy-load operator console into an isolated async chunk (never bundled into public entry JS)
const AdminPortal = React.lazy(() =>
  import('./pages/AdminPortal').then((m) => ({ default: m.AdminPortal }))
);

// Hidden operator console hash (never linked from public UI)
const ADMIN_HASH = (import.meta.env.VITE_ADMIN_HASH || '#jb-ops-console').trim();

const DOWNLOAD_CATALOG: Record<string, { href: string; fileName: string; bytesSize: number }> = {
  'win-x64': {
    href: '/download/JubaoDesk-Setup-1.8.4-x64.exe',
    fileName: 'JubaoDesk-Setup-1.8.4-x64.exe',
    bytesSize: 139690000,
  },
};

export default function App() {
  const isAdminHash = () => window.location.hash === ADMIN_HASH;
  const [isAdmin, setIsAdmin] = useState<boolean>(() => isAdminHash());
  const [pathname, setPathname] = useState<string>(() => window.location.pathname || '/');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [bag, setBag] = useState<BagItem[]>([{ id: 'win-x64', name: 'Windows 专业版 v1.8.4 (x64)', size: '133.2 MB' }]);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 2800);
  }, []);

  const navigate = useCallback((nextPath: string) => {
    const clean = nextPath.startsWith('/') ? nextPath : `/${nextPath}`;
    if (window.location.hash) {
      window.history.pushState({}, '', clean);
      setIsAdmin(false);
    } else if (window.location.pathname !== clean) {
      window.history.pushState({}, '', clean);
    }
    setPathname(clean);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  useEffect(() => {
    const onPop = () => {
      setIsAdmin(isAdminHash());
      setPathname(window.location.pathname || '/');
    };
    const onHash = () => setIsAdmin(isAdminHash());
    window.addEventListener('popstate', onPop);
    window.addEventListener('hashchange', onHash);
    return () => {
      window.removeEventListener('popstate', onPop);
      window.removeEventListener('hashchange', onHash);
    };
  }, []);

  // Silent PV/UV visit beacon on route change
  useEffect(() => {
    if (isAdmin) return;
    try {
      let vid = localStorage.getItem('jb_vid');
      if (!vid) {
        vid = 'v_' + Math.random().toString(36).slice(2, 12);
        localStorage.setItem('jb_vid', vid);
      }
      fetch('/api/v1/analytics/visit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          visitorId: vid,
          path: pathname || '/',
          referrer: document.referrer || '',
        }),
      }).catch(() => {});
    } catch {}
  }, [pathname, isAdmin]);

  if (isAdmin) {
    return (
      <Suspense
        fallback={
          <div className="flex min-h-screen items-center justify-center bg-[#F4F7FB] text-sm font-medium text-slate-500">
            正在加载控制台...
          </div>
        }
      >
        <AdminPortal
          onBackHome={() => {
            window.history.pushState({}, '', '/');
            setIsAdmin(false);
            setPathname('/');
          }}
        />
      </Suspense>
    );
  }

  const handleAddToBag = (ed: { id: string; name: string; size: string }) => {
    setBag((prev) => (prev.some((i) => i.id === ed.id) ? prev : [...prev, ed]));
    setDrawerOpen(true);
    showToast(`已将 ${ed.name} 加入下载清单`);
  };

  return (
    <div className="flex min-h-screen flex-col bg-[#F8FAFC] text-slate-900">
      <SiteHeader
        currentPath={pathname}
        onNavigate={navigate}
        onOpenDownloadDrawer={() => setDrawerOpen(true)}
        onToast={showToast}
      />

      <main className="flex-1">
        {pathname === '/about' ? (
          <AboutPage onNavigate={navigate} />
        ) : pathname === '/contact' ? (
          <ContactPage onNavigate={navigate} onToast={showToast} />
        ) : pathname === '/terms' ? (
          <TermsPage onNavigate={navigate} />
        ) : pathname === '/privacy' ? (
          <PrivacyPage onNavigate={navigate} />
        ) : pathname === '/login' ? (
          <AuthPage initialMode="login" onNavigate={navigate} onToast={showToast} />
        ) : pathname === '/register' ? (
          <AuthPage initialMode="register" onNavigate={navigate} onToast={showToast} />
        ) : pathname === '/forgot' ? (
          <AuthPage initialMode="forgot" onNavigate={navigate} onToast={showToast} />
        ) : (
          <OfficialSite
            onNavigate={navigate}
            onOpenDownload={() => setDrawerOpen(true)}
            onAddToBag={handleAddToBag}
          />
        )}
      </main>

      <SiteFooter onNavigate={navigate} />

      <DownloadDrawer
        open={drawerOpen}
        items={bag}
        onClose={() => setDrawerOpen(false)}
        onRemove={(id) => setBag((prev) => prev.filter((i) => i.id !== id))}
        onDownloadAll={() => {
          const targets = bag
            .map((item) => DOWNLOAD_CATALOG[item.id])
            .filter((entry): entry is NonNullable<typeof entry> => Boolean(entry));
          if (targets.length === 0) {
            showToast('当前清单中没有已发布的安装包');
            return;
          }
          targets.forEach((entry, idx) => {
            fetch('/api/v1/analytics/download', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                version: '1.8.4',
                fileName: entry.fileName,
                bytesSize: entry.bytesSize,
                referrer: document.referrer || '',
              }),
            }).catch(() => {});
            window.setTimeout(() => {
              const a = document.createElement('a');
              a.href = entry.href;
              a.download = entry.fileName;
              a.click();
            }, idx * 250);
          });
          showToast(
            targets.length === 1
              ? `正在下载 ${targets[0].fileName}（官方高速通道）`
              : `已开始下载 ${targets.length} 个所选安装包`
          );
        }}
      />
      <ProgressToast message={toast} />
    </div>
  );
}
