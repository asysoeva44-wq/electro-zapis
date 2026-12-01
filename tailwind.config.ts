import type { Config } from 'tailwindcss';

export default {
  content: ['./web/index.html', './web/src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        pink: {
          50: 'var(--pink-50)',
          100: 'var(--pink-100)',
          200: 'var(--pink-200)',
          300: 'var(--pink-300)',
          500: 'var(--pink-500)',
          700: 'var(--pink-700)',
        },
        ink: 'var(--ink)',
        muted: 'var(--muted)',
        bg: 'var(--bg)',
        danger: 'var(--danger)',
        ok: 'var(--ok)',
      },
      fontFamily: {
        sans: ['-apple-system', '"SF Pro Text"', 'Inter', 'sans-serif'],
      },
      boxShadow: {
        soft: '0 4px 20px rgba(142, 90, 79, 0.10)',
        sheet: '0 -8px 32px rgba(43, 35, 33, 0.18)',
      },
    },
  },
  plugins: [],
} satisfies Config;
