import React from 'react';
import logoImg from '../assets/logo.png';

export function BrandLogo({ size = 34, className = '' }: { size?: number; className?: string }) {
  return (
    <img
      src={logoImg}
      alt="JubaoDesk"
      width={size}
      height={size}
      style={{ width: size, height: size }}
      className={`shrink-0 object-contain ${className}`}
    />
  );
}
