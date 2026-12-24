/** @type {import('tailwindcss').Config} */
import preset from './workspace/tailwind.preset.js'

export default {
  content: [
    './index.html',
    './src/**/*.{ts,tsx}',
    './workspace/src/**/*.{ts,tsx}'
  ],
  presets: [preset]
}
