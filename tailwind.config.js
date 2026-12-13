/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  darkMode: ['selector', '[data-theme="dark"]'],
  theme: {
    extend: {
      colors: {
        canvas: 'var(--color-canvas)',
        surface: 'var(--color-surface)',
        elevated: 'var(--color-elevated)',
        row: 'var(--color-row)',
        header: 'var(--color-header)',
        sidebar: 'var(--color-sidebar)',
        ink: 'var(--color-ink)',
        muted: 'var(--color-muted)',
        line: 'var(--color-line)',
        control: 'var(--color-control-border)',
        hover: 'var(--color-hover)',
        input: 'var(--color-input)',
        overlay: 'var(--color-overlay)',
        obsidian: {
          950: '#040814',
          900: '#060B19',
          800: '#0D152B',
          700: '#16203C',
          600: '#1F2C4E',
        },
        navy: {
          950: '#040814',
          900: '#060B19',
          800: '#0D152B',
          700: '#16203C',
          600: '#1F2C4E',
        },
        brass: {
          300: '#E5CC83',
          400: '#D4AF37',
          500: '#C6A14A',
          600: '#A98635',
        },
        gold: {
          400: '#D4AF37',
          500: '#C6A14A',
          600: '#A98635',
        },
        teal: {
          50: '#F0FDFA',
          100: '#CCFBF1',
          200: '#99F6E4',
          300: '#5EEAD4',
          400: '#2DD4BF',
          500: '#14B8A6',
          600: '#0F766E',
          700: '#0F766E',
          800: '#115E59',
          900: '#134E4A',
        },
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'sans-serif'],
        display: ['Plus Jakarta Sans', 'Inter', 'system-ui', 'sans-serif'],
        mono: ['JetBrains Mono', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      borderColor: {
        DEFAULT: 'var(--color-line)',
      },
      boxShadow: {
        card: 'var(--shadow-card)',
        elevated: 'var(--shadow-elevated)',
      },
    },
  },
  plugins: [],
};
