import React from 'react';
import { Minus, Square, X, Search, UserCircle2, Sun, Moon } from 'lucide-react';
import { BrandMark } from './BrandMark';
import type { AuthUser } from '../types';

interface Props {
  user: AuthUser | null;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onOpenSearch: () => void;
  onOpenAuth: () => void;
  onOpenAccount: () => void;
}

export function TitleBar({ user, theme, onToggleTheme, onOpenSearch, onOpenAuth, onOpenAccount }: Props) {
  return (
    <header className="drag-region flex h-12 shrink-0 items-center justify-between border-b border-slate-200/90 bg-white/95 px-4 backdrop-blur-md transition-colors dark:border-white/[0.06] dark:bg-[#0B101C]/95">
      {/* Left Brand */}
      <div className="flex items-center gap-2.5">
        <BrandMark size={24} />
        <span className="text-[14px] font-bold tracking-tight text-slate-900 dark:text-white">JubaoDesk</span>
        <span className="rounded-md bg-blue-50 px-1.5 py-0.5 text-[10px] font-semibold text-blue-600 ring-1 ring-blue-200 dark:bg-emerald-500/12 dark:text-emerald-300 dark:ring-emerald-400/20">
          免费版
        </span>
      </div>

      {/* Center Global Search & Connect Bar */}
      <button
        onClick={onOpenSearch}
        className="no-drag group flex h-8 w-80 items-center justify-between rounded-lg border border-slate-200 bg-slate-50/90 px-3 text-[12px] text-slate-500 transition-all hover:border-blue-400/60 hover:bg-white hover:text-slate-800 dark:border-white/[0.08] dark:bg-white/[0.03] dark:text-slate-400 dark:hover:border-sky-400/35 dark:hover:bg-white/[0.05] dark:hover:text-slate-200"
      >
        <span className="flex items-center gap-2">
          <Search className="h-3.5 w-3.5 text-slate-400 transition-colors group-hover:text-blue-600 dark:text-slate-500 dark:group-hover:text-sky-400" />
          <span>搜索设备和快速连接</span>
        </span>
        <kbd className="rounded border border-slate-200 bg-white px-1.5 py-0.5 font-mono text-[10px] text-slate-400 dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-500">
          Ctrl + K
        </kbd>
      </button>

      {/* Right Theme Toggle + Account + Window Controls */}
      <div className="no-drag flex items-center gap-2">
        <button
          onClick={onToggleTheme}
          title={theme === 'light' ? '切换黑夜主题' : '切换白天主题'}
          aria-label={theme === 'light' ? '切换黑夜主题' : '切换白天主题'}
          className="flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-[11px] font-medium text-slate-600 transition-colors hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 dark:border-white/[0.08] dark:bg-white/[0.03] dark:text-slate-300 dark:hover:border-sky-400/35 dark:hover:bg-white/[0.07] dark:hover:text-white"
        >
          {theme === 'light' ? (
            <>
              <Moon className="h-3.5 w-3.5 text-blue-600" />
              <span>黑夜</span>
            </>
          ) : (
            <>
              <Sun className="h-3.5 w-3.5 text-amber-400" />
              <span>白天</span>
            </>
          )}
        </button>

        {user ? (
          <button
            onClick={onOpenAccount}
            className="flex items-center gap-2 rounded-full border border-slate-200 bg-slate-50 py-1 pr-3 pl-1 text-[12px] text-slate-700 transition-colors hover:border-blue-300 hover:bg-blue-50/70 dark:border-white/[0.08] dark:bg-white/[0.03] dark:text-slate-200 dark:hover:border-sky-400/35 dark:hover:bg-white/[0.06]"
          >
            <span
              className="flex h-6 w-6 items-center justify-center rounded-full text-[11px] font-bold text-white"
              style={{ backgroundColor: user.avatarColor || '#2563EB' }}
            >
              {user.username.slice(0, 1).toUpperCase()}
            </span>
            <span className="max-w-[90px] truncate font-medium">{user.username}</span>
          </button>
        ) : (
          <button
            onClick={onOpenAuth}
            className="flex items-center gap-1.5 rounded-full border border-blue-200 bg-blue-50 px-3 py-1 text-[12px] font-semibold text-blue-600 transition-colors hover:bg-blue-100 dark:border-sky-400/25 dark:bg-sky-500/12 dark:text-sky-300 dark:hover:bg-sky-500/20"
          >
            <UserCircle2 className="h-3.5 w-3.5" />
            <span>登录 / 注册</span>
          </button>
        )}

        <div className="ml-1 flex items-center gap-0.5 border-l border-slate-200 pl-2 dark:border-white/[0.07]">
          <button
            onClick={() => window.jubaodesk.minimize()}
            aria-label="最小化"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-white/[0.07] dark:hover:text-white"
          >
            <Minus className="h-3.5 w-3.5" />
          </button>
          <button
            onClick={() => window.jubaodesk.maximize()}
            aria-label="最大化"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-white/[0.07] dark:hover:text-white"
          >
            <Square className="h-3 w-3" />
          </button>
          <button
            onClick={() => window.jubaodesk.close()}
            aria-label="关闭"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-rose-500 hover:text-white dark:text-slate-400 dark:hover:bg-rose-500/80 dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>
    </header>
  );
}
