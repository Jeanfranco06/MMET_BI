import type { Config } from 'tailwindcss';
import colors from 'tailwindcss/colors';

const config: Config = {
  content: ['./src/**/*.{js,ts,jsx,tsx,mdx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['var(--font-inter)', 'system-ui', 'sans-serif'],
        display: ['var(--font-jakarta)', 'var(--font-inter)', 'system-ui', 'sans-serif'],
      },
      colors: {
        // Shared blue brand palette for existing utility classes in both portals.
        indigo: colors.blue,
        violet: colors.blue,
        purple: colors.blue,
        fuchsia: colors.blue,
        sidebar: {
          DEFAULT: '#FFFFFF',
          surface: '#F8FAFF',
          hover: '#EEF2FF',
          border: '#E5EAF5',
        },
        brand: {
          teal: '#10B981',
          indigo: '#468ee5',
          violet: '#63a3f1',
          blue: '#3B82F6',
        },
      },
      boxShadow: {
        card: '0 4px 20px -4px rgb(37 99 235 / 0.06), 0 1px 3px 0 rgb(15 23 42 / 0.04)',
        'card-hover': '0 14px 30px -8px rgb(37 99 235 / 0.14), 0 4px 10px -2px rgb(15 23 42 / 0.05)',
        'nav-active': '0 8px 20px -6px rgb(37 99 235 / 0.55)',
      },
    },
  },
  plugins: [],
};

export default config;
