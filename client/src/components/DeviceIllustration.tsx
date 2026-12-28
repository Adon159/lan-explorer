import React from 'react';
import { DeviceType } from '../types';

interface DeviceIllustrationProps {
  type: DeviceType;
  size?: number;
  isSelf?: boolean;
}

export const DeviceIllustration: React.FC<DeviceIllustrationProps> = ({
  type,
  size = 64,
  isSelf = false
}) => {
  if (type === 'phone') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 64 64"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="device-svg"
        aria-hidden="true"
      >
        {/* Chassis */}
        <rect
          x="19"
          y="7"
          width="26"
          height="50"
          rx="5"
          fill="var(--svg-body)"
          stroke="var(--svg-stroke)"
          strokeWidth="1.75"
        />
        {/* Screen */}
        <rect
          x="21.5"
          y="10.5"
          width="21"
          height="43"
          rx="3"
          fill="var(--svg-screen)"
          stroke="var(--svg-inner-stroke)"
          strokeWidth="1"
        />
        {/* Subtle monochrome diagonal sheen */}
        <path
          d="M22.5 28L38 11.5H41.5L22.5 32.5V28Z"
          fill="var(--svg-sheen)"
        />
        {/* Speaker pill */}
        <rect
          x="28"
          y="12.5"
          width="8"
          height="1.6"
          rx="0.8"
          fill="var(--svg-detail)"
        />
        {/* Home bar */}
        <rect
          x="27"
          y="50.5"
          width="10"
          height="1.5"
          rx="0.75"
          fill="var(--svg-detail)"
        />
        {isSelf && (
          <circle cx="44" cy="10" r="4" fill="var(--accent)" stroke="var(--bg-canvas)" strokeWidth="1.5" />
        )}
      </svg>
    );
  }

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className="device-svg"
      aria-hidden="true"
    >
      {/* Monitor outer frame */}
      <rect
        x="7"
        y="10"
        width="50"
        height="34"
        rx="3.5"
        fill="var(--svg-body)"
        stroke="var(--svg-stroke)"
        strokeWidth="1.75"
      />
      {/* Monitor inner screen */}
      <rect
        x="10"
        y="13"
        width="44"
        height="27"
        rx="1.5"
        fill="var(--svg-screen)"
        stroke="var(--svg-inner-stroke)"
        strokeWidth="1"
      />
      {/* Subtle monochrome window/sheen */}
      <path
        d="M11 29L27 14H33L11 35V29Z"
        fill="var(--svg-sheen)"
      />
      {/* Minimalist Windows-style grid hint on screen */}
      <rect x="27" y="22" width="4.5" height="4.5" rx="0.6" fill="var(--svg-detail)" opacity="0.55" />
      <rect x="32.5" y="22" width="4.5" height="4.5" rx="0.6" fill="var(--svg-detail)" opacity="0.35" />
      <rect x="27" y="27.5" width="4.5" height="4.5" rx="0.6" fill="var(--svg-detail)" opacity="0.35" />
      <rect x="32.5" y="27.5" width="4.5" height="4.5" rx="0.6" fill="var(--svg-detail)" opacity="0.55" />
      {/* Stand neck */}
      <path
        d="M28.5 44H35.5L37 51H27L28.5 44Z"
        fill="var(--svg-body)"
        stroke="var(--svg-stroke)"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      {/* Stand base */}
      <rect
        x="21"
        y="51"
        width="22"
        height="3"
        rx="1.5"
        fill="var(--svg-body)"
        stroke="var(--svg-stroke)"
        strokeWidth="1.5"
      />
      {isSelf && (
        <circle cx="55" cy="12" r="4" fill="var(--accent)" stroke="var(--bg-canvas)" strokeWidth="1.5" />
      )}
    </svg>
  );
};
