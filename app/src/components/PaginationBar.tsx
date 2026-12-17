import React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { PaginationMeta } from '../types';

interface Props {
  pagination: PaginationMeta;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
}

export function PaginationBar({ pagination, onPageChange, onPageSizeChange }: Props) {
  const { page, pageSize, total, totalPages } = pagination;
  const start = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const end = Math.min(total, page * pageSize);

  const pages: number[] = [];
  const from = Math.max(1, page - 2);
  const to = Math.min(totalPages, from + 4);
  for (let i = from; i <= to; i++) pages.push(i);

  return (
    <div className="flex shrink-0 items-center justify-between border-t border-slate-200 bg-slate-50/90 px-4 py-2.5 text-[11px] text-slate-500 dark:border-white/[0.06] dark:bg-[#0B101C]/70 dark:text-slate-400">
      <div className="flex items-center gap-3">
        <span>
          显示 <strong className="font-mono text-slate-800 dark:text-slate-200">{start}–{end}</strong> / 共{' '}
          <strong className="font-mono text-slate-800 dark:text-slate-200">{total}</strong> 条
        </span>
        <select
          value={pageSize}
          onChange={(e) => onPageSizeChange(Number(e.target.value))}
          aria-label="每页显示条数"
          className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] text-slate-700 focus:border-blue-500 focus:outline-none dark:border-white/10 dark:bg-[#090E1A] dark:text-slate-300 dark:focus:border-sky-400/60"
        >
          <option value={10}>10 条 / 页</option>
          <option value={20}>20 条 / 页</option>
          <option value={50}>50 条 / 页</option>
        </select>
      </div>

      <div className="flex items-center gap-1">
        <button
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
          className="inline-flex h-7 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 text-slate-600 transition-colors hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40 dark:border-white/10 dark:bg-white/[0.03] dark:text-slate-300 dark:hover:bg-white/[0.08]"
        >
          <ChevronLeft className="h-3.5 w-3.5" />
          上一页
        </button>

        {pages.map((p) => (
          <button
            key={p}
            onClick={() => onPageChange(p)}
            className={`h-7 min-w-7 rounded-lg px-2 font-mono text-[11px] font-medium transition-colors ${
              p === page
                ? 'bg-blue-600 text-white shadow-xs dark:bg-sky-500/25 dark:text-sky-300 dark:ring-1 dark:ring-sky-400/40'
                : 'text-slate-600 hover:bg-slate-200/70 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-white/[0.06] dark:hover:text-white'
            }`}
          >
            {p}
          </button>
        ))}

        <button
          disabled={page >= totalPages}
          onClick={() => onPageChange(page + 1)}
          className="inline-flex h-7 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 text-slate-600 transition-colors hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40 dark:border-white/10 dark:bg-white/[0.03] dark:text-slate-300 dark:hover:bg-white/[0.08]"
        >
          下一页
          <ChevronRight className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
