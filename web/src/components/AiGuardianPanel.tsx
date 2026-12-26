import React, { useCallback, useEffect, useState } from 'react';
import {
  Bot,
  ShieldCheck,
  ShieldAlert,
  Activity,
  Cpu,
  HardDrive,
  Ban,
  RefreshCw,
  Wrench,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Plus,
  Trash2,
  Sliders,
  X,
  Radio,
  Sparkles,
  MessageSquare,
  Send,
} from 'lucide-react';
import { AdminPagination, type AdminPaginationMeta } from './AdminPagination';

interface GuardianFinding {
  id: string;
  category: string;
  status: 'pass' | 'warn' | 'critical';
  title: string;
  detail: string;
}

interface GuardianConfig {
  enabled: boolean;
  autoBanEnabled: boolean;
  highDefenseMode: boolean;
  blockDisposableEmail: boolean;
  regIpDailyLimit: number;
  otpGlobalPerMin: number;
  apiIpPerMin: number;
  banDurationMin: number;
  autoWalCheckpoint: boolean;
}

interface LlmRecommendation {
  priority: string;
  category: string;
  title: string;
  action: string;
}

interface LlmReport {
  id?: number;
  provider: string;
  model: string;
  latencyMs: number;
  threatAssessment: string;
  summary: string;
  recommendations: LlmRecommendation[];
  suggestHighDefense?: boolean;
  createdAt: string;
}

interface GuardianSnapshot {
  agent: {
    name: string;
    status: string;
    startedAt: string;
    lastPatrolAt: string | null;
    patrolCount: number;
    patrolIntervalSec: number;
    llm?: {
      configured: boolean;
      primary: { provider: string; model: string; ready: boolean } | null;
      fallback: { provider: string; model: string; ready: boolean } | null;
    };
  };
  config: GuardianConfig;
  latestLlmReport?: LlmReport | null;
  report: {
    healthScore: number;
    threatLevel: 'low' | 'medium' | 'high';
    summary: string;
    findings: GuardianFinding[];
    metrics: {
      cpuLoad: number;
      cpuCores: number;
      memUsedPct: number;
      memTotalMb: number;
      memUsedMb: number;
      uptimeSec: number;
      dbSizeBytes: number;
      walSizeBytes: number;
      wsStats: { hostsOnline: number; activePairs: number };
    };
    stats1h: {
      securityEvents: number;
      failedLogins: number;
      newRegistrations: number;
      activeBans: number;
      openIssues: number;
    };
    checkedAt: string;
  };
}

interface BanRow {
  ip: string;
  reason: string;
  source: string;
  severity: string;
  hit_count: number;
  banned_at: string;
  expires_at: string;
}

interface ActionRow {
  id: number;
  action_type: string;
  target: string;
  severity: string;
  summary: string;
  detail: string;
  trigger_source: string;
  created_at: string;
}

type SubTab = 'audit' | 'chat' | 'bans' | 'actions' | 'policy';

interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
  meta?: string;
}

export function AiGuardianPanel({
  token,
  onUnauthorized,
}: {
  token: string;
  onUnauthorized?: () => void;
}) {
  const [subTab, setSubTab] = useState<SubTab>('audit');
  const [snap, setSnap] = useState<GuardianSnapshot | null>(null);
  const [bans, setBans] = useState<BanRow[]>([]);
  const [bansPageSize, setBansPageSize] = useState(15);
  const [bansPage, setBansPage] = useState<AdminPaginationMeta>({ page: 1, pageSize: 15, total: 0, totalPages: 1 });
  const [actions, setActions] = useState<ActionRow[]>([]);
  const [actionsPageSize, setActionsPageSize] = useState(15);
  const [actionsPage, setActionsPage] = useState<AdminPaginationMeta>({ page: 1, pageSize: 15, total: 0, totalPages: 1 });
  const [busy, setBusy] = useState<string>('');
  const [toast, setToast] = useState<string>('');

  // Manual ban modal
  const [showBanModal, setShowBanModal] = useState(false);
  const [banIpInput, setBanIpInput] = useState('');
  const [banReasonInput, setBanReasonInput] = useState('异常探测/恶意刷接口');
  const [banDurationInput, setBanDurationInput] = useState('120');
  const [banModalError, setBanModalError] = useState('');

  // Policy draft
  const [cfgDraft, setCfgDraft] = useState<GuardianConfig | null>(null);

  // AI Ops Chat state
  const [chatMsgs, setChatMsgs] = useState<ChatMessage[]>([
    {
      role: 'assistant',
      content: '您好，我是 JubaoDesk 常驻 AI 安全与运维守护智能体（DeepSeek 主引擎 + 通义千问热备）。已实时接入生产主机指标、安全事件、注册风控与异常遥测，请直接提问。',
      meta: '系统就绪',
    },
  ]);
  const [chatInput, setChatInput] = useState('');

  const flash = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? '' : cur)), 3200);
  }, []);

  const guardianFetch = useCallback(
    async <T = Record<string, any>>(url: string, init: RequestInit = {}): Promise<{ ok: boolean; status: number; data: T }> => {
      try {
        const r = await fetch(url, {
          ...init,
          headers: {
            Authorization: `Bearer ${token}`,
            ...(init.body ? { 'Content-Type': 'application/json' } : {}),
            ...(init.headers || {}),
          },
        });
        if (r.status === 401) {
          onUnauthorized?.();
          return { ok: false, status: 401, data: { message: '管理员会话已失效，请重新登录' } as T };
        }
        const raw = await r.text();
        let parsed: Record<string, unknown> = {};
        try {
          parsed = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
        } catch {
          parsed = {};
        }
        return { ok: r.ok, status: r.status, data: parsed as T };
      } catch {
        return { ok: false, status: 0, data: { message: '网络请求失败，请检查网络连接' } as T };
      }
    },
    [token, onUnauthorized]
  );

  const loadStatus = useCallback(async () => {
    const res = await guardianFetch<GuardianSnapshot>('/api/v1/admin/guardian/status');
    if (res.ok && res.data?.config) {
      setSnap(res.data);
      setCfgDraft((prev) => prev || res.data.config);
    }
  }, [guardianFetch]);

  const loadBans = useCallback(
    async (page = 1, size = bansPageSize) => {
      const res = await guardianFetch<{ bans?: BanRow[]; pagination?: AdminPaginationMeta; message?: string }>(
        `/api/v1/admin/guardian/bans?page=${page}&pageSize=${size}`
      );
      if (res.ok) {
        setBans(res.data.bans || []);
        if (res.data.pagination) setBansPage(res.data.pagination);
      } else if (res.status !== 401) {
        flash(res.data.message || '加载封禁列表失败');
      }
    },
    [guardianFetch, bansPageSize, flash]
  );

  const loadActions = useCallback(
    async (page = 1, size = actionsPageSize) => {
      const res = await guardianFetch<{ actions?: ActionRow[]; pagination?: AdminPaginationMeta; message?: string }>(
        `/api/v1/admin/guardian/actions?page=${page}&pageSize=${size}`
      );
      if (res.ok) {
        setActions(res.data.actions || []);
        if (res.data.pagination) setActionsPage(res.data.pagination);
      } else if (res.status !== 401) {
        flash(res.data.message || '加载处置记录失败');
      }
    },
    [guardianFetch, actionsPageSize, flash]
  );

  useEffect(() => {
    loadStatus();
    loadBans(1);
    loadActions(1);
    const t = window.setInterval(() => {
      loadStatus();
    }, 15000);
    return () => window.clearInterval(t);
  }, [loadStatus, loadBans, loadActions]);

  const handleAiAnalyze = async () => {
    setBusy('llm');
    try {
      const res = await guardianFetch<{ snapshot?: GuardianSnapshot; llmReport?: { provider?: string; latencyMs?: number }; message?: string }>(
        '/api/v1/admin/guardian/ai-analyze',
        { method: 'POST' }
      );
      if (res.ok && res.data.snapshot) {
        setSnap(res.data.snapshot);
        loadActions(1);
        flash(`AI 深度研判完成（${res.data.llmReport?.provider || 'LLM'} · ${res.data.llmReport?.latencyMs || 0}ms）`);
      } else {
        flash(res.data.message || 'AI 深度研判暂时不可用');
      }
    } finally {
      setBusy('');
    }
  };

  const handleSendChat = async (customPrompt?: string) => {
    const q = (customPrompt !== undefined ? customPrompt : chatInput).trim();
    if (!q || busy === 'chat') return;
    const priorHistory = chatMsgs.slice(-6).map((m) => ({ role: m.role, content: m.content }));
    setChatMsgs((prev) => [...prev, { role: 'user', content: q }]);
    setChatInput('');
    setBusy('chat');
    try {
      const res = await guardianFetch<{ reply?: string; provider?: string; model?: string; latencyMs?: number; message?: string }>(
        '/api/v1/admin/guardian/chat',
        {
          method: 'POST',
          body: JSON.stringify({
            message: q,
            history: priorHistory,
          }),
        }
      );
      if (res.ok && res.data.reply) {
        setChatMsgs((prev) => [
          ...prev,
          { role: 'assistant', content: res.data.reply!, meta: `${res.data.provider} (${res.data.model}) · ${res.data.latencyMs}ms` },
        ]);
        loadActions(1);
      } else {
        setChatMsgs((prev) => [
          ...prev,
          { role: 'assistant', content: res.data.message || '调用大模型失败，请稍后重试', meta: '异常' },
        ]);
      }
    } finally {
      setBusy('');
    }
  };

  const handleScan = async () => {
    setBusy('scan');
    try {
      const res = await guardianFetch<{ snapshot?: GuardianSnapshot; message?: string }>('/api/v1/admin/guardian/scan', {
        method: 'POST',
      });
      if (res.ok) {
        if (res.data.snapshot) setSnap(res.data.snapshot);
        loadActions(1);
        flash('AI 守护深度安全审计已完成');
      } else {
        flash(res.data.message || '安全巡检执行失败');
      }
    } finally {
      setBusy('');
    }
  };

  const handleHeal = async () => {
    setBusy('heal');
    try {
      const res = await guardianFetch<{ heal?: { summary?: string }; message?: string }>('/api/v1/admin/guardian/heal', {
        method: 'POST',
      });
      if (res.ok) {
        await loadStatus();
        await loadBans(1);
        await loadActions(1);
        flash(`系统自愈完成：${res.data.heal?.summary || '已优化'}`);
      } else {
        flash(res.data.message || '系统自愈执行失败');
      }
    } finally {
      setBusy('');
    }
  };

  const handleToggleHighDefense = async () => {
    if (!snap) return;
    setBusy('defense');
    try {
      const nextVal = !snap.config.highDefenseMode;
      const res = await guardianFetch<{ config?: GuardianConfig; message?: string }>('/api/v1/admin/guardian/config', {
        method: 'PUT',
        body: JSON.stringify({ highDefenseMode: nextVal }),
      });
      if (res.ok && res.data.config) {
        setCfgDraft(res.data.config);
        await loadStatus();
        await loadActions(1);
        flash(nextVal ? '已切换至【紧急高防模式】（限流减半、封禁阈值收紧）' : '已恢复标准防护模式');
      } else {
        flash(res.data.message || '切换防护模式失败');
      }
    } finally {
      setBusy('');
    }
  };

  const handleSavePolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cfgDraft) return;
    setBusy('policy');
    try {
      const res = await guardianFetch<{ config?: GuardianConfig; message?: string }>('/api/v1/admin/guardian/config', {
        method: 'PUT',
        body: JSON.stringify(cfgDraft),
      });
      if (res.ok && res.data.config) {
        setCfgDraft(res.data.config);
        await loadStatus();
        await loadActions(1);
        flash('AI 守护策略已保存并实时生效');
      } else {
        flash(res.data.message || '保存策略失败，请重试');
      }
    } finally {
      setBusy('');
    }
  };

  const handleManualBan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!banIpInput.trim()) return;
    setBanModalError('');
    setBusy('ban');
    try {
      const targetIp = banIpInput.trim();
      const res = await guardianFetch<{ message?: string }>('/api/v1/admin/guardian/bans', {
        method: 'POST',
        body: JSON.stringify({
          ip: targetIp,
          reason: banReasonInput.trim() || '管理员手动封禁',
          durationMin: Number(banDurationInput) || 120,
        }),
      });
      if (res.ok) {
        setShowBanModal(false);
        setBanIpInput('');
        setBanModalError('');
        await loadBans(1);
        await loadStatus();
        await loadActions(1);
        flash(`已立即封禁 IP ${targetIp}`);
      } else {
        setBanModalError(res.data.message || '封禁失败，请核对 IP 格式');
      }
    } finally {
      setBusy('');
    }
  };

  const handleUnban = async (ip: string) => {
    const res = await guardianFetch<{ message?: string }>(`/api/v1/admin/guardian/bans/${encodeURIComponent(ip)}`, {
      method: 'DELETE',
    });
    if (res.ok) {
      await loadBans(bansPage.page);
      await loadStatus();
      await loadActions(1);
      flash(`已解除 IP ${ip} 封禁`);
    } else {
      flash(res.data.message || '解除封禁失败');
    }
  };

  const score = snap?.report.healthScore ?? 100;
  const scoreTone =
    score >= 85
      ? 'text-emerald-600 bg-emerald-50 ring-emerald-200'
      : score >= 65
      ? 'text-amber-600 bg-amber-50 ring-amber-200'
      : 'text-rose-600 bg-rose-50 ring-rose-200';

  return (
    <div className="space-y-6">
      {toast && (
        <div className="flex items-center gap-2 rounded-xl border border-blue-200 bg-blue-50 px-4 py-2.5 text-xs font-semibold text-blue-700">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-blue-600" />
          <span>{toast}</span>
        </div>
      )}

      {/* Top AI Guardian Command Banner */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className={`flex h-16 w-16 flex-col items-center justify-center rounded-2xl ring-1 ${scoreTone}`}>
              <span className="text-2xl font-black leading-none">{score}</span>
              <span className="mt-1 text-[10px] font-bold">安全评分</span>
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <Bot className="h-5 w-5 text-blue-600" />
                <h2 className="text-base font-extrabold text-slate-900">JubaoDesk AI 守护智能体</h2>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700">
                  <Radio className="h-3 w-3 animate-pulse" />
                  {snap?.agent.status === 'active' ? '7×24 常驻守护中' : '已暂停'}
                </span>
                {snap?.agent.llm?.configured && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-bold text-indigo-700">
                    <Sparkles className="h-3 w-3" />
                    {snap.agent.llm.primary ? snap.agent.llm.primary.provider : ''}
                    {snap.agent.llm.primary && snap.agent.llm.fallback ? ' + ' : ''}
                    {snap.agent.llm.fallback ? '通义千问热备' : ''}
                  </span>
                )}
                {snap?.config.highDefenseMode && (
                  <span className="rounded-full bg-rose-600 px-2.5 py-0.5 text-[11px] font-bold text-white">
                    高防模式生效中
                  </span>
                )}
              </div>
              <p className="mt-1.5 text-xs font-medium text-slate-600">
                {snap?.report.summary || '正在同步系统安全态势与主机遥测...'}
              </p>
              <div className="mt-1 text-[11px] text-slate-400">
                已巡检 {snap?.agent.patrolCount ?? 0} 次（每 {snap?.agent.patrolIntervalSec ?? 30}s 自动巡检） · 最近巡检：
                {snap?.agent.lastPatrolAt ? new Date(snap.agent.lastPatrolAt).toLocaleTimeString('zh-CN') : '初始化中'}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              onClick={handleAiAnalyze}
              disabled={busy === 'llm'}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-indigo-700 disabled:opacity-60"
            >
              <Sparkles className={`h-3.5 w-3.5 ${busy === 'llm' ? 'animate-spin' : ''}`} />
              {busy === 'llm' ? 'AI 研判中...' : 'AI 深度研判'}
            </button>
            <button
              onClick={handleScan}
              disabled={busy === 'scan'}
              className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2.5 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-blue-700 disabled:opacity-60"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${busy === 'scan' ? 'animate-spin' : ''}`} />
              立即深度巡检
            </button>
            <button
              onClick={handleHeal}
              disabled={busy === 'heal'}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 transition-colors hover:border-blue-300 hover:text-blue-600 disabled:opacity-60"
            >
              <Wrench className="h-3.5 w-3.5" />
              一键系统自愈
            </button>
            <button
              onClick={handleToggleHighDefense}
              disabled={busy === 'defense'}
              className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-semibold transition-colors disabled:opacity-60 ${
                snap?.config.highDefenseMode
                  ? 'bg-rose-600 text-white hover:bg-rose-700'
                  : 'border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100'
              }`}
            >
              <ShieldAlert className="h-3.5 w-3.5" />
              {snap?.config.highDefenseMode ? '关闭高防模式' : '紧急高防模式'}
            </button>
          </div>
        </div>

        {/* Real-time Ops & Threat KPI Strip */}
        {snap && (
          <div className="mt-6 grid grid-cols-2 gap-3.5 lg:grid-cols-5">
            <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3.5">
              <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500">
                <span>主机负载 / 内存</span>
                <Cpu className="h-3.5 w-3.5 text-blue-600" />
              </div>
              <div className="mt-2 text-lg font-extrabold text-slate-900">
                {snap.report.metrics.memUsedPct}%
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500">
                Load {snap.report.metrics.cpuLoad} ({snap.report.metrics.cpuCores} 核)
              </div>
            </div>

            <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3.5">
              <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500">
                <span>SQLite / WAL</span>
                <HardDrive className="h-3.5 w-3.5 text-indigo-600" />
              </div>
              <div className="mt-2 text-lg font-extrabold text-slate-900">
                {(snap.report.metrics.dbSizeBytes / 1024 / 1024).toFixed(2)} MB
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500">
                WAL {(snap.report.metrics.walSizeBytes / 1024 / 1024).toFixed(2)} MB
              </div>
            </div>

            <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3.5">
              <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500">
                <span>活跃封禁 IP</span>
                <Ban className="h-3.5 w-3.5 text-rose-600" />
              </div>
              <div className="mt-2 text-lg font-extrabold text-rose-600">
                {snap.report.stats1h.activeBans}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500">
                近 1h 安全事件 {snap.report.stats1h.securityEvents} 次
              </div>
            </div>

            <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3.5">
              <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500">
                <span>近 1h 注册 / 失败</span>
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
              </div>
              <div className="mt-2 text-lg font-extrabold text-slate-900">
                {snap.report.stats1h.newRegistrations} / {snap.report.stats1h.failedLogins}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500">新注册 / 登录失败</div>
            </div>

            <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3.5">
              <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500">
                <span>实时远控中继</span>
                <Activity className="h-3.5 w-3.5 text-sky-600" />
              </div>
              <div className="mt-2 text-lg font-extrabold text-slate-900">
                {snap.report.metrics.wsStats.hostsOnline} 台
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500">
                活跃远控会话 {snap.report.metrics.wsStats.activePairs} 对
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Sub-Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 shadow-xs">
          {(
            [
              { key: 'audit', label: '安全审计与 AI 研判' },
              { key: 'chat', label: 'AI 运维对话' },
              { key: 'bans', label: `自动封禁黑名单 (${bansPage.total})` },
              { key: 'actions', label: 'AI 守护处置流水' },
              { key: 'policy', label: '防御策略与限流阈值' },
            ] as const
          ).map((t) => (
            <button
              key={t.key}
              onClick={() => setSubTab(t.key)}
              className={`rounded-lg px-4 py-2 text-xs font-semibold transition-colors ${
                subTab === t.key ? 'bg-blue-600 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {subTab === 'bans' && (
          <button
            onClick={() => setShowBanModal(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-rose-700"
          >
            <Plus className="h-3.5 w-3.5" />
            手动封禁 IP
          </button>
        )}
      </div>

      {/* SUBTAB 1: AUDIT FINDINGS + LATEST LLM REPORT */}
      {subTab === 'audit' && snap && (
        <div className="space-y-5">
          {snap.latestLlmReport && (
            <div className="rounded-2xl border border-indigo-200 bg-indigo-50/50 p-5 shadow-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-extrabold text-indigo-950">
                  <Sparkles className="h-4.5 w-4.5 text-indigo-600" />
                  最新 AI 大模型安全与运维研判报告
                </div>
                <span className="font-mono text-[11px] font-semibold text-indigo-700">
                  {snap.latestLlmReport.provider} · {snap.latestLlmReport.model} · {snap.latestLlmReport.latencyMs}ms ·{' '}
                  {new Date(snap.latestLlmReport.createdAt).toLocaleString('zh-CN')}
                </span>
              </div>
              <p className="mt-2.5 text-xs leading-relaxed font-medium text-slate-800">{snap.latestLlmReport.summary}</p>
              {snap.latestLlmReport.recommendations?.length > 0 && (
                <div className="mt-3.5 grid grid-cols-1 gap-2.5 md:grid-cols-2">
                  {snap.latestLlmReport.recommendations.map((rec, i) => (
                    <div key={i} className="rounded-xl border border-indigo-100 bg-white p-3.5">
                      <div className="flex items-center gap-2">
                        <span
                          className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                            rec.priority === 'P0'
                              ? 'bg-rose-100 text-rose-700'
                              : rec.priority === 'P1'
                              ? 'bg-amber-100 text-amber-700'
                              : 'bg-blue-100 text-blue-700'
                          }`}
                        >
                          {rec.priority}
                        </span>
                        <span className="text-xs font-bold text-slate-900">{rec.title}</span>
                      </div>
                      <p className="mt-1 text-[11.5px] leading-relaxed text-slate-600">{rec.action}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {snap.report.findings.map((f) => (
              <div key={f.id} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3">
                    {f.status === 'pass' ? (
                      <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
                    ) : f.status === 'warn' ? (
                      <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-500" />
                    ) : (
                      <XCircle className="mt-0.5 h-5 w-5 shrink-0 text-rose-600" />
                    )}
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600">
                          {f.category}
                        </span>
                        <span className="text-sm font-bold text-slate-900">{f.title}</span>
                      </div>
                      <p className="mt-1.5 text-xs leading-relaxed text-slate-600">{f.detail}</p>
                    </div>
                  </div>
                  <span
                    className={`shrink-0 rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                      f.status === 'pass'
                        ? 'bg-emerald-50 text-emerald-700'
                        : f.status === 'warn'
                        ? 'bg-amber-50 text-amber-700'
                        : 'bg-rose-50 text-rose-700'
                    }`}
                  >
                    {f.status === 'pass' ? '通过' : f.status === 'warn' ? '需关注' : '高危'}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* SUBTAB 2: AI OPS & SECURITY CHAT */}
      {subTab === 'chat' && (
        <div className="flex h-[520px] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50 px-5 py-3">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
              <MessageSquare className="h-4 w-4 text-blue-600" />
              AI 守护运维控制台（自动读取实时主机/DB/安全事件上下文）
            </div>
            <div className="flex flex-wrap gap-1.5">
              {[
                '评估当前系统安全与承载力',
                '分析近24小时攻击与异常注册',
                '给出防暴力注册与防逆向优化建议',
              ].map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => handleSendChat(q)}
                  disabled={busy === 'chat'}
                  className="rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-[11px] font-semibold text-blue-700 hover:bg-blue-100 disabled:opacity-50"
                >
                  {q}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 space-y-3 overflow-y-auto p-5">
            {chatMsgs.map((m, idx) => (
              <div key={idx} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                <div
                  className={`max-w-[82%] rounded-2xl px-4 py-3 text-xs leading-relaxed whitespace-pre-wrap ${
                    m.role === 'user'
                      ? 'bg-blue-600 text-white'
                      : 'border border-slate-200 bg-slate-50 text-slate-800'
                  }`}
                >
                  <div>{m.content}</div>
                  {m.meta && (
                    <div className="mt-1.5 font-mono text-[10px] text-slate-400">{m.meta}</div>
                  )}
                </div>
              </div>
            ))}
            {busy === 'chat' && (
              <div className="text-xs font-medium text-indigo-600">AI 守护智能体正在分析实时数据并生成回复...</div>
            )}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSendChat();
            }}
            className="flex items-center gap-2.5 border-t border-slate-100 bg-white p-3.5"
          >
            <input
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              placeholder="输入运维或安全问题，例如：现在有没有异常 IP 在刷注册？服务器负载健康吗？"
              className="h-10 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-xs text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none"
            />
            <button
              type="submit"
              disabled={busy === 'chat' || !chatInput.trim()}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-blue-600 px-4 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" />
              发送
            </button>
          </form>
        </div>
      )}

      {/* SUBTAB 2: IP BANS */}
      {subTab === 'bans' && (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-100 bg-slate-50 text-slate-500">
                <tr>
                  <th className="px-4 py-3 font-semibold">封禁 IP</th>
                  <th className="px-4 py-3 font-semibold">触发原因</th>
                  <th className="px-4 py-3 font-semibold">来源</th>
                  <th className="px-4 py-3 font-semibold">拦截次数</th>
                  <th className="px-4 py-3 font-semibold">解封时间</th>
                  <th className="px-4 py-3 text-right font-semibold">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-slate-700">
                {bans.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-12 text-center text-slate-400">
                      当前无生效中的封禁 IP，系统运行健康
                    </td>
                  </tr>
                ) : (
                  bans.map((b) => (
                    <tr key={b.ip} className="hover:bg-slate-50">
                      <td className="px-4 py-3 font-mono font-bold text-rose-600">{b.ip}</td>
                      <td className="max-w-xs truncate px-4 py-3">{b.reason}</td>
                      <td className="px-4 py-3">
                        <span className="rounded-md bg-blue-50 px-2 py-0.5 text-[10px] font-bold text-blue-700">
                          {b.source === 'manual' ? '人工封禁' : 'AI 自动封禁'}
                        </span>
                      </td>
                      <td className="px-4 py-3 font-mono">{b.hit_count}</td>
                      <td className="px-4 py-3 font-mono text-[11px] text-slate-500">
                        {new Date(b.expires_at).toLocaleString('zh-CN')}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          onClick={() => handleUnban(b.ip)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-600 hover:border-emerald-300 hover:text-emerald-700"
                        >
                          <Trash2 className="h-3 w-3" />
                          解封
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          <div className="border-t border-slate-100 px-4 py-3">
            <AdminPagination
              meta={bansPage}
              onPageChange={(p) => loadBans(p)}
              onPageSizeChange={(s) => {
                setBansPageSize(s);
                loadBans(1, s);
              }}
            />
          </div>
        </div>
      )}

      {/* SUBTAB 3: AI GUARDIAN ACTIONS */}
      {subTab === 'actions' && (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-100 bg-slate-50 text-slate-500">
                <tr>
                  <th className="px-4 py-3 font-semibold">时间</th>
                  <th className="px-4 py-3 font-semibold">动作类型</th>
                  <th className="px-4 py-3 font-semibold">目标</th>
                  <th className="px-4 py-3 font-semibold">摘要</th>
                  <th className="px-4 py-3 font-semibold">详情</th>
                  <th className="px-4 py-3 font-semibold">执行者</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-slate-700">
                {actions.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-12 text-center text-slate-400">
                      暂无 AI 守护处置记录
                    </td>
                  </tr>
                ) : (
                  actions.map((a) => (
                    <tr key={a.id} className="hover:bg-slate-50">
                      <td className="whitespace-nowrap px-4 py-3 font-mono text-[11px] text-slate-500">
                        {new Date(a.created_at).toLocaleString('zh-CN')}
                      </td>
                      <td className="px-4 py-3 font-mono text-[11px] font-semibold text-blue-700">{a.action_type}</td>
                      <td className="px-4 py-3 font-mono text-[11px]">{a.target || '-'}</td>
                      <td className="px-4 py-3 font-semibold text-slate-900">{a.summary}</td>
                      <td className="max-w-xs truncate px-4 py-3 text-slate-500" title={a.detail}>
                        {a.detail}
                      </td>
                      <td className="px-4 py-3">
                        <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                          {a.trigger_source === 'operator' ? '管理员' : 'AI 智能体'}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          <div className="border-t border-slate-100 px-4 py-3">
            <AdminPagination
              meta={actionsPage}
              onPageChange={(p) => loadActions(p)}
              onPageSizeChange={(s) => {
                setActionsPageSize(s);
                loadActions(1, s);
              }}
            />
          </div>
        </div>
      )}

      {/* SUBTAB 4: POLICY & THRESHOLDS */}
      {subTab === 'policy' && cfgDraft && (
        <form onSubmit={handleSavePolicy} className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <Sliders className="h-4 w-4 text-blue-600" />
            AI 自动防御与限流阈值配置（保存即刻生效，无需重启服务）
          </div>

          <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-2">
            {(
              [
                { key: 'enabled', label: '启用 AI 守护智能体常驻监控与拦截' },
                { key: 'autoBanEnabled', label: '命中恶意扫描 / 高频爆破时自动封禁 IP' },
                { key: 'blockDisposableEmail', label: '拦截一次性/临时垃圾邮箱注册' },
                { key: 'autoWalCheckpoint', label: 'SQLite WAL > 16MB 时自动执行安全压缩合并' },
              ] as const
            ).map((item) => (
              <label
                key={item.key}
                className="flex cursor-pointer items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-4 py-3"
              >
                <span className="text-xs font-semibold text-slate-800">{item.label}</span>
                <input
                  type="checkbox"
                  checked={Boolean(cfgDraft[item.key])}
                  onChange={(e) => setCfgDraft({ ...cfgDraft, [item.key]: e.target.checked })}
                  className="h-4 w-4 accent-blue-600"
                />
              </label>
            ))}
          </div>

          <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-4">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-600">单 IP 每日最大注册数</label>
              <input
                type="number"
                min={1}
                max={100}
                value={cfgDraft.regIpDailyLimit}
                onChange={(e) => setCfgDraft({ ...cfgDraft, regIpDailyLimit: Number(e.target.value) })}
                className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-600">全局 OTP 每分钟熔断上限</label>
              <input
                type="number"
                min={10}
                max={5000}
                value={cfgDraft.otpGlobalPerMin}
                onChange={(e) => setCfgDraft({ ...cfgDraft, otpGlobalPerMin: Number(e.target.value) })}
                className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-600">单 IP 每分钟 API 限流</label>
              <input
                type="number"
                min={30}
                max={2000}
                value={cfgDraft.apiIpPerMin}
                onChange={(e) => setCfgDraft({ ...cfgDraft, apiIpPerMin: Number(e.target.value) })}
                className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-600">自动封禁时长（分钟）</label>
              <input
                type="number"
                min={5}
                max={10080}
                value={cfgDraft.banDurationMin}
                onChange={(e) => setCfgDraft({ ...cfgDraft, banDurationMin: Number(e.target.value) })}
                className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </div>
          </div>

          <div className="mt-6 flex justify-end">
            <button
              type="submit"
              disabled={busy === 'policy'}
              className="rounded-xl bg-blue-600 px-5 py-2.5 text-xs font-semibold text-white shadow-xs hover:bg-blue-700 disabled:opacity-60"
            >
              {busy === 'policy' ? '保存中...' : '保存并立即生效'}
            </button>
          </div>
        </form>
      )}

      {/* Manual Ban Fixed-Height Modal */}
      {showBanModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-xs">
          <form
            onSubmit={handleManualBan}
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">手动封禁异常 IP</h3>
              <button
                type="button"
                onClick={() => {
                  setShowBanModal(false);
                  setBanModalError('');
                }}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            {banModalError && (
              <div className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-600">
                {banModalError}
              </div>
            )}
            <div className="mt-4 space-y-3.5">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">目标 IP 地址</label>
                <input
                  required
                  value={banIpInput}
                  onChange={(e) => setBanIpInput(e.target.value)}
                  placeholder="例如 1.2.3.4"
                  className="h-10 w-full rounded-xl border border-slate-200 px-3 font-mono text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">封禁原因</label>
                <input
                  required
                  value={banReasonInput}
                  onChange={(e) => setBanReasonInput(e.target.value)}
                  className="h-10 w-full rounded-xl border border-slate-200 px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">封禁时长（分钟）</label>
                <input
                  required
                  type="number"
                  min={5}
                  max={43200}
                  value={banDurationInput}
                  onChange={(e) => setBanDurationInput(e.target.value)}
                  className="h-10 w-full rounded-xl border border-slate-200 px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>
            </div>
            <div className="mt-6 flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setShowBanModal(false)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={busy === 'ban'}
                className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-60"
              >
                确认封禁
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
