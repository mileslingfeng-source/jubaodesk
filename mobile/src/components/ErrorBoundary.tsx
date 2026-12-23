import React from 'react';

interface State {
  hasError: boolean;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex h-full w-full flex-col items-center justify-center bg-[#F3F6FB] px-6 text-center dark:bg-[#090D16]">
          <div className="w-full max-w-sm rounded-3xl border border-slate-200 bg-white p-7 shadow-xl dark:border-white/10 dark:bg-[#11192B]">
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">页面遇到临时异常</h2>
            <p className="mt-2 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              点击下方按钮即可快速恢复，您的云端设备数据不受任何影响。
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-5 h-11 w-full rounded-2xl bg-blue-600 text-sm font-semibold text-white active:scale-[0.98]"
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
