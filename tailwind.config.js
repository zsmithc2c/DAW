/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx,js,jsx}'],
  theme: {
    extend: {
      colors: {
        ink: '#0c0d14',
        slate: '#101123',
        panel: '#16182c',
        accent: '#5dd1ff',
        warning: '#ffb347',
      },
      boxShadow: {
        panel: '0 6px 30px rgba(4, 8, 20, 0.45)',
      },
      fontFamily: {
        display: ['"Space Grotesk"', 'system-ui', 'sans-serif'],
        mono: ['"IBM Plex Mono"', 'monospace'],
      },
    },
  },
  plugins: [],
}
