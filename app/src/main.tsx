import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { SessionHud } from './components/SessionHud';
import { ErrorBoundary } from './components/ErrorBoundary';
import { initRendererTelemetry } from './lib/telemetry';
import './index.css';

initRendererTelemetry();

const isSessionHud = window.location.hash === '#session-hud';

try {
  if (localStorage.getItem('jubaodesk_theme') === 'dark') {
    document.documentElement.classList.add('dark');
  } else {
    document.documentElement.classList.remove('dark');
  }
} catch {}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary>
      {isSessionHud ? <SessionHud /> : <App />}
    </ErrorBoundary>
  </React.StrictMode>
);
