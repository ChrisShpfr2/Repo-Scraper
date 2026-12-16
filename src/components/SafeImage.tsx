import React, { useState } from 'react';
import { Image as ImageIcon, Package } from 'lucide-react';

interface SafeScreenshotProps {
  src: string;
  alt: string;
  title: string;
  className?: string;
}

export const SafeScreenshot: React.FC<SafeScreenshotProps> = ({
  src,
  alt,
  title,
  className = '',
}) => {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-slate-100 text-slate-400 border-b border-slate-200 select-none ${className}`}
      >
        <ImageIcon className="w-6 h-6 mb-1.5 text-slate-400" />
        <span className="text-xs font-medium text-slate-500 px-4 text-center truncate max-w-full">
          {title}
        </span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      loading="lazy"
      onError={() => setFailed(true)}
      className={className}
    />
  );
};

interface SafeLogoProps {
  src: string;
  alt: string;
  name: string;
  className?: string;
}

export const SafeLogo: React.FC<SafeLogoProps> = ({
  src,
  alt,
  name,
  className = 'w-9 h-9 rounded-lg',
}) => {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <div
        className={`flex items-center justify-center bg-slate-100 border border-slate-200 text-slate-600 shrink-0 ${className}`}
        aria-label={alt}
      >
        <Package className="w-4 h-4" />
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      loading="lazy"
      onError={() => setFailed(true)}
      className={`object-cover bg-white border border-slate-200 shrink-0 ${className}`}
    />
  );
};
