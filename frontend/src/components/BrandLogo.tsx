'use client';

interface BrandLogoProps {
  variant?: 'dark' | 'light';
  compact?: boolean;
  flat?: boolean;
  subtitle?: string;
}

export function BrandLogo({
  variant = 'light',
  compact = false,
  flat = false,
  subtitle = 'Bienestar Universitario',
}: BrandLogoProps) {
  const isDark = variant === 'dark';

  return (
    <div className="flex items-center gap-3 select-none min-w-0">
      <div
        className={`relative flex items-center justify-center w-10 h-10 rounded-xl shrink-0 ${flat ? '' : 'shadow-sm'} ${
          isDark
            ? 'bg-gradient-to-br from-indigo-500/25 via-violet-500/20 to-blue-500/25 border border-indigo-400/30'
            : 'bg-gradient-to-br from-indigo-50 via-white to-blue-50 border border-indigo-100'
        }`}
      >
        <svg
          viewBox="0 0 36 36"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          className="w-6 h-6"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id="mm-grad-left" x1="4" y1="28" x2="18" y2="8" gradientUnits="userSpaceOnUse">
              <stop stopColor="#387aca" />
              <stop offset="1" stopColor="#63a3f1" />
            </linearGradient>
            <linearGradient id="mm-grad-right" x1="18" y1="8" x2="32" y2="28" gradientUnits="userSpaceOnUse">
              <stop stopColor="#468ee5" />
              <stop offset="1" stopColor="#3B82F6" />
            </linearGradient>
          </defs>
          <path
            d="M6.5 26.5L11.5 10.5C12.1 8.6 14.7 8.4 15.6 10.2L18 15L20.4 10.2C21.3 8.4 23.9 8.6 24.5 10.5L29.5 26.5"
            stroke="url(#mm-grad-left)"
            strokeWidth="4.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M18 15L20.4 10.2C21.3 8.4 23.9 8.6 24.5 10.5L29.5 26.5"
            stroke="url(#mm-grad-right)"
            strokeWidth="4.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="18" cy="24.5" r="2.2" fill="#3B82F6" />
        </svg>
      </div>

      {!compact && (
        <div className="min-w-0 leading-tight">
          <div className="flex items-center gap-1.5">
            <span
              className={`font-display text-[16px] font-extrabold tracking-tight truncate ${
                isDark ? 'text-white' : 'text-slate-900'
              }`}
            >
              MindMetrics
            </span>
            <span
              className={`inline-flex items-center px-1.5 py-0.5 rounded-md text-[10px] font-bold tracking-wider uppercase ${
                isDark
                  ? 'bg-indigo-500/20 text-indigo-200 border border-indigo-400/30'
                  : 'bg-indigo-50 text-indigo-700 border border-indigo-200/80'
              }`}
            >
              BI
            </span>
          </div>
          {subtitle && (
            <p
              className={`text-[11px] truncate mt-0.5 ${
                isDark ? 'text-slate-400' : 'text-slate-500'
              }`}
            >
              {subtitle}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
