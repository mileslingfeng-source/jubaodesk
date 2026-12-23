import React from 'react';
import { BrandLogo } from './BrandLogo';
import { TG_GROUP_URL, TG_SUPPORT_HANDLE, TG_SUPPORT_URL, GITHUB_REPO_URL } from '../pages/SubPages';

export function SiteFooter({ onNavigate }: { onNavigate: (path: string) => void }) {
  return (
    <footer className="border-t border-slate-200 bg-white pt-14 pb-10 text-sm text-slate-500">
      <div className="mx-auto w-full max-w-[1440px] px-8 lg:px-14">
        <div className="grid grid-cols-1 gap-10 pb-10 md:grid-cols-12">
          <div className="md:col-span-5">
            <button
              type="button"
              onClick={() => onNavigate('/')}
              className="flex items-center gap-2.5 text-left font-extrabold text-slate-900"
            >
              <BrandLogo size={30} />
              <span>JubaoDesk v1.8.2</span>
            </button>
            <p className="mt-3 max-w-md text-xs leading-relaxed text-slate-500">
              专业、流畅、全用户永久免费的开源远程控制平台。提供 60fps 低延迟远程桌面、一键快捷访问、树状分组设备云同步与端到端加密保护。
            </p>
          </div>

          <div className="space-y-2.5 text-xs md:col-span-2">
            <div className="font-bold text-slate-900">产品与资源</div>
            <div className="flex flex-col gap-2">
              <button type="button" onClick={() => onNavigate('/')} className="text-left hover:text-blue-600">首页概览</button>
              <button type="button" onClick={() => onNavigate('/login')} className="text-left hover:text-blue-600">账号登录</button>
              <button type="button" onClick={() => onNavigate('/register')} className="text-left hover:text-blue-600">免费注册</button>
              <a href={GITHUB_REPO_URL} target="_blank" rel="noreferrer" className="hover:text-blue-600">GitHub 开源仓库</a>
            </div>
          </div>

          <div className="space-y-2.5 text-xs md:col-span-3">
            <div className="font-bold text-slate-900">官方社区与客服</div>
            <div className="flex flex-col gap-2">
              <a href={TG_GROUP_URL} target="_blank" rel="noreferrer" className="font-medium text-blue-600 hover:underline">
                加入 Telegram 官方交流群 (t.me/jubaodesk)
              </a>
              <a href={TG_SUPPORT_URL} target="_blank" rel="noreferrer" className="hover:text-blue-600">
                Telegram 官方客服：{TG_SUPPORT_HANDLE}
              </a>
              <button type="button" onClick={() => onNavigate('/contact')} className="text-left hover:text-blue-600">
                联系我们 / 技术支持
              </button>
            </div>
          </div>

          <div className="space-y-2.5 text-xs md:col-span-2">
            <div className="font-bold text-slate-900">合规与法律</div>
            <div className="flex flex-col gap-2">
              <button type="button" onClick={() => onNavigate('/about')} className="text-left hover:text-blue-600">关于我们</button>
              <button type="button" onClick={() => onNavigate('/terms')} className="text-left hover:text-blue-600">用户服务协议</button>
              <button type="button" onClick={() => onNavigate('/privacy')} className="text-left hover:text-blue-600">隐私政策</button>
            </div>
          </div>
        </div>

        <div className="flex flex-col items-center justify-between gap-3 border-t border-slate-100 pt-6 text-xs text-slate-400 sm:flex-row">
          <span>© 2026 JubaoDesk · MIT Open Source · 端到端加密传输</span>
          <span>Telegram 客服：{TG_SUPPORT_HANDLE} · 官方交流群：t.me/jubaodesk</span>
        </div>
      </div>
    </footer>
  );
}
