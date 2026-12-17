import React from 'react';
import { webTelemetry } from '../lib/telemetry';

interface State {
  hasError: boolean;
}

export class WebErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    try {
      webTelemetry.captureError(error, { componentStack: info.componentStack });
    } catch {
      // silent telemetry failure
    }
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen flex-col items-center justify-center bg-[#F8FAFC] px-6 text-center text-slate-900">
          <div className="max-w-md rounded-3xl border border-slate-200 bg-white p-8 shadow-xl">
            <h1 className="text-xl font-bold text-slate-900">页面渲染遇到异常</h1>
            <p className="mt-2 text-sm text-slate-500">
              我们已经自动记录了匿名诊断信息。请点击下方按钮重新加载页面。
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-6 rounded-xl bg-blue-600 px-6 py-2.5 text-sm font-semibold text-white hover:bg-blue-700"
            >
              重新加载
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
