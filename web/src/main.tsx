import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { WebErrorBoundary } from './components/WebErrorBoundary';
import { webTelemetry } from './lib/telemetry';
import './index.css';

webTelemetry.init();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <WebErrorBoundary>
      <App />
    </WebErrorBoundary>
  </React.StrictMode>
);
