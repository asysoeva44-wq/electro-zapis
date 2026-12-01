import type { Config } from 'tailwindcss';

/** CSS-variable colour that still honours Tailwind opacity modifiers (`bg-danger/10`). */
const c = (v: string) => `color-mix(in srgb, var(${v}) calc(<alpha-value> * 100%), transparent)`;

export default {
  content: ['./web/index.html', './web/src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        pink: {
          50: c('--pink-50'),
          100: c('--pink-100'),
          200: c('--pink-200'),
          300: c('--pink-300'),
          500: c('--pink-500'),
          700: c('--pink-700'),
        },
        ink: c('--ink'),
        muted: c('--muted'),
        bg: c('--bg'),
        danger: c('--danger'),
        ok: c('--ok'),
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
