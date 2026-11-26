import type { Config } from "tailwindcss";

/**
 * NoticePilot — "Paper to Plan" design tokens.
 * Ink (warm graphite neutrals), Paper (warm surfaces), Highlighter (the signature accent)
 * and Pilot blue (actions, kept from the original brand).
 */
const EASE_INK = "cubic-bezier(0.22, 1, 0.36, 1)";

const config: Config = {
  content: ["./src/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: {
    extend: {
      colors: {
        // Surfaces that used to be pure white become warm paper everywhere.
        white: "#FFFDF8",
        ink: {
          950: "#0A0E1A",
          900: "#151A28",
          800: "#232938",
          700: "#353C4C",
          600: "#4A5162",
          500: "#5B6170",
          400: "#80858F",
          300: "#C9C5BA",
          200: "#E2DDD0",
          100: "#EEE9DD",
          50: "#F7F4EC",
        },
        paper: {
          DEFAULT: "#FFFDF8",
          50: "#F7F4EC",
          100: "#EFEADF",
          200: "#E4DDCD",
        },
        hl: {
          DEFAULT: "#FFD43B",
          soft: "#FFE47F",
          deep: "#F2B705",
        },
        brand: {
          50: "#EEF1FE",
          100: "#DCE3FD",
          200: "#BFCBFC",
          300: "#93A8FA",
          400: "#6080F6",
          500: "#3B5BF2",
          600: "#2547EB",
          700: "#1D36D2",
          800: "#1E2FA8",
          900: "#1E2C85",
        },
      },
      fontFamily: {
        sans: [
          "var(--font-sans)",
          "Inter",
          "ui-sans-serif",
          "system-ui",
          "-apple-system",
          "Segoe UI",
          "Roboto",
          "Helvetica Neue",
          "Arial",
          "sans-serif",
        ],
        display: ["var(--font-display)", "Georgia", "Times New Roman", "serif"],
        mono: [
          "var(--font-mono)",
          "ui-monospace",
          "SFMono-Regular",
          "Menlo",
          "Consolas",
          "monospace",
        ],
      },
      boxShadow: {
        soft: "0 1px 2px 0 rgb(21 26 40 / 0.05)",
        card: "0 1px 0 0 rgb(21 26 40 / 0.03), 0 1px 3px -1px rgb(21 26 40 / 0.08)",
        pop: "0 18px 40px -18px rgb(21 26 40 / 0.28), 0 3px 8px -3px rgb(21 26 40 / 0.10)",
        sheet: "0 1px 0 0 rgb(21 26 40 / 0.04), 0 10px 24px -14px rgb(21 26 40 / 0.22)",
      },
      transitionTimingFunction: {
        ink: EASE_INK,
      },
      keyframes: {
        "fade-in": {
          from: { opacity: "0", transform: "translateY(4px)" },
          to: { opacity: "1", transform: "translateY(0)" },
        },
        "scale-in": {
          from: { opacity: "0", transform: "scale(0.97)" },
          to: { opacity: "1", transform: "scale(1)" },
        },
        "page-in": {
          from: { opacity: "0", transform: "translateY(6px)" },
          to: { opacity: "1", transform: "none" },
        },
        "sheet-in": {
          from: { opacity: "0", transform: "translateY(16px)" },
          to: { opacity: "1", transform: "translateY(0)" },
        },
        "hl-sweep": {
          from: { transform: "scaleX(0)" },
          to: { transform: "scaleX(1)" },
        },
        "check-pop": {
          "0%": { transform: "scale(0.6)", opacity: "0" },
          "100%": { transform: "scale(1)", opacity: "1" },
        },
        scan: {
          "0%": { transform: "translateY(-2px)", opacity: "0" },
          "15%": { opacity: "1" },
          "85%": { opacity: "1" },
          "100%": { transform: "translateY(26px)", opacity: "0" },
        },
        shimmer: {
          "100%": { transform: "translateX(100%)" },
        },
      },
      animation: {
        "fade-in": `fade-in 0.24s ${EASE_INK}`,
        "scale-in": `scale-in 0.2s ${EASE_INK}`,
        // "backwards" so no transform lingers: fixed-position dialogs inside pages keep working.
        "page-in": `page-in 0.28s ${EASE_INK} backwards`,
        "sheet-in": `sheet-in 0.26s ${EASE_INK} both`,
        "hl-sweep": `hl-sweep 0.45s ${EASE_INK} both`,
        "check-pop": `check-pop 0.3s ${EASE_INK} both`,
        scan: "scan 1.6s ease-in-out infinite",
      },
    },
  },
  plugins: [],
};

export default config;
