import React from 'react';
import logoImg from '../assets/logo.png';

export function BrandMark({ size = 28 }: { size?: number }) {
  return (
    <img
      src={logoImg}
      alt="JubaoDesk"
      width={size}
      height={size}
      style={{ width: size, height: size }}
      className="shrink-0 object-contain"
    />
  );
}
