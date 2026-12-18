/** @type {import('tailwindcss').Config} */
import preset from '../oceditor-workspace/tailwind.preset.js'

export default {
  content: [
    './index.html',
    './src/**/*.{ts,tsx}',
    '../oceditor-workspace/src/**/*.{ts,tsx}'
  ],
  presets: [preset]
}
