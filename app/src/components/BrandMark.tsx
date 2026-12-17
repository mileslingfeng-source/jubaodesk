import React from 'react';

export function BrandMark({ size = 28 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className="shrink-0"
    >
      <defs>
        <linearGradient id="jb-bg" x1="2" y1="2" x2="38" y2="38" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#0EA5E9" />
          <stop offset="55%" stopColor="#2563EB" />
          <stop offset="100%" stopColor="#1D4ED8" />
        </linearGradient>
        <linearGradient id="jb-beam" x1="12" y1="14" x2="28" y2="24" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#67E8F9" />
          <stop offset="100%" stopColor="#FFFFFF" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="36" height="36" rx="10" fill="url(#jb-bg)" />
      <rect x="2.5" y="2.5" width="35" height="35" rx="9.5" stroke="white" strokeOpacity="0.24" />
      <rect x="9" y="10.5" width="22" height="15" rx="3.2" fill="#091326" fillOpacity="0.58" stroke="white" strokeWidth="1.9" />
      <path d="M16 29.5H24" stroke="white" strokeWidth="1.9" strokeLinecap="round" />
      <path d="M20 25.5V29.5" stroke="white" strokeWidth="1.9" strokeLinecap="round" />
      <path d="M14.5 15.5L18.5 18L14.5 20.5" stroke="url(#jb-beam)" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M20.5 20.5H25.5" stroke="white" strokeWidth="1.9" strokeLinecap="round" />
      <circle cx="30.5" cy="10.5" r="3" fill="#10B981" stroke="#090D16" strokeWidth="1.4" />
    </svg>
  );
}
