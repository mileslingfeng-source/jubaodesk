/**
 * JubaoDesk <-> AnyMail Cloud v2.3 Unified Mail Sender
 * Strictly follows ANYMAIL_INTEGRATION_GUIDE.md:
 *   POST {ANYMAIL_BASE_URL}/api/v1/send
 *   Headers: X-API-Key, User-Agent, Content-Type: application/json
 */

const ANYMAIL_BASE_URL = (process.env.ANYMAIL_BASE_URL || 'http://127.0.0.1:18090').replace(/\/+$/, '');
const ANYMAIL_API_KEY = (process.env.ANYMAIL_API_KEY || '').trim();
const ANYMAIL_FROM_ADDRESS = (process.env.ANYMAIL_FROM_ADDRESS || 'no-reply@example.com').trim().toLowerCase();
const ANYMAIL_FROM_NAME = (process.env.ANYMAIL_FROM_NAME || 'JubaoDesk 安全中心').trim();

function buildVerificationHtml(code, purposeLabel) {
  return `
    <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI','PingFang SC','Microsoft YaHei',sans-serif;max-width:480px;margin:0 auto;padding:28px;border:1px solid #e2e8f0;border-radius:16px;background:#ffffff;">
      <div style="font-size:18px;font-weight:800;color:#0f172a;letter-spacing:-0.02em;">JubaoDesk · ${purposeLabel}</div>
      <p style="margin:14px 0 0;color:#475569;font-size:14px;line-height:1.6;">
        您正在进行 <strong>${purposeLabel}</strong>，请在 10 分钟内输入以下 6 位安全验证码：
      </p>
      <div style="font-size:34px;font-weight:800;letter-spacing:8px;color:#2563eb;background:#eff6ff;border:1px solid #bfdbfe;padding:18px;border-radius:12px;text-align:center;margin:20px 0;font-family:Consolas,monospace;">
        ${code}
      </div>
      <p style="margin:0;color:#94a3b8;font-size:12px;line-height:1.5;">
        验证码 10 分钟内有效，请勿泄露给他人。如非本人操作请忽略本邮件。
      </p>
    </div>
  `.trim();
}

export async function sendVerificationEmailViaAnyMail(toEmail, code, purpose = 'register') {
  if (!ANYMAIL_API_KEY) {
    throw new Error('后端尚未配置 ANYMAIL_API_KEY 环境变量');
  }
  const purposeLabel = purpose === 'reset' ? '找回密码验证' : '注册邮箱验证';
  const subject = `【JubaoDesk】您的${purposeLabel}码：${code}`;
  const html = buildVerificationHtml(code, purposeLabel);
  const text = `【JubaoDesk】您的${purposeLabel}码为 ${code}，10 分钟内有效，请勿泄露给他人。`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const res = await fetch(`${ANYMAIL_BASE_URL}/api/v1/send`, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'X-API-Key': ANYMAIL_API_KEY,
        'User-Agent': 'JubaoDesk-MailClient/1.2',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        to: toEmail,
        from_address: ANYMAIL_FROM_ADDRESS,
        from_name: ANYMAIL_FROM_NAME,
        subject,
        html,
        text,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.ok) {
      const detail = data?.detail || data?.message || `HTTP ${res.status}`;
      throw new Error(detail);
    }
    return { ok: true, id: data.id || '', from: data.from || ANYMAIL_FROM_ADDRESS };
  } finally {
    clearTimeout(timer);
  }
}
