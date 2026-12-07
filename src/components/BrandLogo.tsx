'use client';

import React from 'react';

interface BrandLogoProps {
  /** Pixel size of the square emblem (width & height) */
  size?: number;
  className?: string;
}

/**
 * Official KOPKAR Al-Azhar BSD Brand Emblem
 * Perisai Kubah Islami & Pertumbuhan (Emerald + Emas)
 */
export const BrandLogo: React.FC<BrandLogoProps> = ({ size = 40, className = '' }) => {
  return (
    <img
      src="/logo-kopkar.svg"
      alt="Logo KOPKAR Al-Azhar BSD"
      width={size}
      height={size}
      style={{ width: size, height: size }}
      className={`shrink-0 select-none object-contain ${className}`}
    />
  );
};
