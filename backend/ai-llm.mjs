/**
 * Dual-Provider LLM Client for JubaoDesk AI Guardian
 * Primary: DeepSeek (deepseek-chat)
 * Fallback: Alibaba Qwen / DashScope (qwen-plus)
 * Zero-Secret Policy: Keys are read ONLY from environment variables.
 */

const DEEPSEEK_API_URL = (process.env.DEEPSEEK_API_URL || 'https://api.deepseek.com/v1/chat/completions').trim();
const DEEPSEEK_MODEL = (process.env.DEEPSEEK_MODEL || 'deepseek-chat').trim();

const QWEN_API_URL = (
  process.env.QWEN_API_URL || 'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions'
).trim();
const QWEN_MODEL = (process.env.QWEN_MODEL || 'qwen-plus').trim();

export function getLlmProviderStatus() {
  const hasDeepSeek = Boolean((process.env.DEEPSEEK_API_KEY || '').trim());
  const hasQwen = Boolean((process.env.QWEN_API_KEY || '').trim());
  return {
    configured: hasDeepSeek || hasQwen,
    primary: hasDeepSeek ? { provider: 'DeepSeek', model: DEEPSEEK_MODEL, ready: true } : null,
    fallback: hasQwen ? { provider: '通义千问 (Qwen)', model: QWEN_MODEL, ready: true } : null,
  };
}

async function callOpenAiCompatible({ url, apiKey, model, messages, temperature = 0.25, maxTokens = 900, timeoutMs = 22000 }) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const started = Date.now();
  try {
    const res = await fetch(url, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
        'User-Agent': 'JubaoDesk-AiGuardian/1.8.2',
      },
      body: JSON.stringify({
        model,
        messages,
        temperature,
        max_tokens: maxTokens,
      }),
    });
    const raw = await res.text();
    let parsed = {};
    try {
      parsed = raw ? JSON.parse(raw) : {};
    } catch {
      parsed = {};
    }
    if (!res.ok) {
      const msg = parsed?.error?.message || parsed?.message || `HTTP ${res.status}`;
      throw new Error(msg);
    }
    const content = String(parsed?.choices?.[0]?.message?.content || '').trim();
    if (!content) throw new Error('Empty LLM response');
    return {
      ok: true,
      content,
      model: parsed?.model || model,
      latencyMs: Date.now() - started,
      usage: parsed?.usage || null,
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function invokeGuardianLlm(messages, opts = {}) {
  const deepseekKey = (process.env.DEEPSEEK_API_KEY || '').trim();
  const qwenKey = (process.env.QWEN_API_KEY || '').trim();
  const preferFallback = Boolean(opts.preferFallback);

  const chain = [];
  if (deepseekKey) {
    chain.push({ provider: 'DeepSeek', url: DEEPSEEK_API_URL, apiKey: deepseekKey, model: DEEPSEEK_MODEL });
  }
  if (qwenKey) {
    chain.push({ provider: '通义千问', url: QWEN_API_URL, apiKey: qwenKey, model: QWEN_MODEL });
  }
  if (preferFallback && chain.length === 2) {
    chain.reverse();
  }
  if (chain.length === 0) {
    return { ok: false, error: '未配置大模型 API Key，当前使用本地规则引擎' };
  }

  const errors = [];
  for (const target of chain) {
    try {
      const result = await callOpenAiCompatible({
        url: target.url,
        apiKey: target.apiKey,
        model: target.model,
        messages,
        temperature: opts.temperature ?? 0.25,
        maxTokens: opts.maxTokens ?? 900,
        timeoutMs: opts.timeoutMs ?? 22000,
      });
      return {
        ok: true,
        provider: target.provider,
        model: result.model,
        content: result.content,
        latencyMs: result.latencyMs,
        usage: result.usage,
      };
    } catch (err) {
      errors.push(`${target.provider}: ${String(err?.message || err)}`);
    }
  }
  return { ok: false, error: errors.join(' | ') };
}
