/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ["./src/**/*.{ts,tsx}"],
  darkMode: "class",
  theme: {
    extend: {
      colors: {
        firecrawl: {
          primary: "#FF4C00",
          accent: "#FF4C00",
          link: "#FF4D00",
          bg: "#F9F9F9",
          text: "#262626",
          "bg-dark": "#1A1A1A",
          "surface-dark": "#2A2A2A",
          "text-dark": "#E5E5E5"
        }
      },
      fontFamily: {
        mono: ["'SF Mono'", "'Fira Code'", "'Fira Mono'", "Menlo", "monospace"]
      }
    }
  },
  plugins: []
}
