import React from 'react';
import { captureRendererError } from '../lib/telemetry';

interface State {
  hasError: boolean;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    captureRendererError(error, { componentStack: info?.componentStack || '' });
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex h-screen w-screen flex-col items-center justify-center bg-[#F3F6FB] p-8 text-center text-slate-900 dark:bg-[#090D16] dark:text-slate-200">
          <div className="max-w-sm rounded-2xl border border-slate-200 bg-white p-7 shadow-xl dark:border-white/10 dark:bg-[#11192B]">
            <h2 className="text-base font-bold text-slate-900 dark:text-white">界面遇到了一点小问题</h2>
            <p className="mt-2 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              点击下方按钮即可快速恢复，您的设备和配置数据均安全无损。
            </p>
            <button
              onClick={() => window.location.reload()}
              className="mt-5 rounded-xl bg-[#2563EB] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#1D4ED8]"
            >
              重新加载界面
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
