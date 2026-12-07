import { useState } from 'react';
import { Workflow } from 'lucide-react';

interface BrandLogoProps {
  variant?: 'header' | 'hero';
  className?: string;
}

const LOGO_SRC = '/assets/aistudio/Logic_Builder_Flowchart_Logo_c638d779.png';

export function BrandLogo({ variant = 'header', className = '' }: BrandLogoProps) {
  const [imgFailed, setImgFailed] = useState(false);

  const imgHeightClass =
    variant === 'hero' ? 'h-9 sm:h-11 w-auto' : 'h-7 sm:h-8 w-auto';

  const containerPadding =
    variant === 'hero'
      ? 'px-3 py-1.5 rounded-xl'
      : 'px-2 py-1 rounded-lg';

  if (imgFailed) {
    return (
      <span
        className={`inline-flex items-center gap-2 whitespace-nowrap shrink-0 ${className}`}
      >
        <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-[#F59E0B] to-[#F97316] text-[#0B111C] shadow-sm">
          <Workflow className="h-4 w-4" />
        </span>
        <span className="text-base font-bold tracking-tight text-slate-900 dark:text-[#F8FAFC]">
          Logic{' '}
          <span className="text-[#EA580C] dark:text-[#F59E0B]">Builder</span>
        </span>
      </span>
    );
  }

  return (
    <span
      className={`inline-flex items-center shrink-0 bg-transparent dark:bg-[#F8FAFC] dark:shadow-sm ${containerPadding} ${className}`}
    >
      <img
        src={LOGO_SRC}
        alt="Logic Builder"
        referrerPolicy="no-referrer"
        onError={() => setImgFailed(true)}
        className={`${imgHeightClass} object-contain select-none`}
      />
    </span>
  );
}
