/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        pitch: '#0b1510',
        turf: '#12241b',
        emeraldLive: '#10b981',
      },
    },
  },
  plugins: [],
};
