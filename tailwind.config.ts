import type { Config } from 'tailwindcss';

/** Theme colour from an `r g b` channel variable; honours opacity modifiers (`bg-danger/10`) on every engine. */
const c = (v: string) => `rgb(var(${v}) / <alpha-value>)`;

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
