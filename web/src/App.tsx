import React, { useEffect, useState } from 'react';
import { OfficialSite } from './pages/OfficialSite';
import { AdminPortal } from './pages/AdminPortal';

// Hidden console route configurable via VITE_ADMIN_HASH; never linked from public UI
const ADMIN_HASH = (import.meta.env.VITE_ADMIN_HASH || '#jb-ops-console').trim();

export default function App() {
  const isAdminHash = () => window.location.hash === ADMIN_HASH;
  const [route, setRoute] = useState<'home' | 'admin'>(() => (isAdminHash() ? 'admin' : 'home'));

  useEffect(() => {
    const onHash = () => setRoute(isAdminHash() ? 'admin' : 'home');
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  if (route === 'admin') {
    return (
      <AdminPortal
        onBackHome={() => {
          window.location.hash = '';
          setRoute('home');
        }}
      />
    );
  }
  return <OfficialSite />;
}
