# React + TypeScript + Vite

This template provides a minimal setup to get React working in Vite with HMR and some ESLint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Oxc](https://oxc.rs)
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/)

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the ESLint configuration

If you are developing a production application, we recommend updating the configuration to enable type-aware lint rules:

## Adaptive Mobile UX & Font-Scaling Policy

- **Preserve system scaling:** Never add `text-size-adjust: none`, `@capacitor/text-zoom`, or native WebView `setTextZoom` overrides to suppress user accessibility preferences (`src/index.css` preserves `-webkit-text-size-adjust: 100%; text-size-adjust: 100%;`).
- **Prefer `@container` (`rem`) queries & fluid reflow:** Dense multi-column UI (such as `WorkoutSessionPage` set logger and `WorkoutSessionDetailPage` history tables) wraps sets in `@container` and stacks into card layouts automatically when `containerWidth / rootFontSize` drops below its `rem` threshold (e.g., `@[34rem]:`, `@[30rem]:`).
- **Allow natural wrapping:** Use `min-w-0`, `flex-wrap`, `break-words`, and `min-h-*` rather than `truncate`, `whitespace-nowrap`, `line-clamp-*`, or fixed heights on essential interactive controls and data summaries.
- **Matrix verification:** Run `npx playwright test e2e/responsive.spec.ts` to test `320px`, `360px`, `393px`, and `412px` viewports across `100%`–`200%` font scales. Note that Chromium root-font scaling approximates `rem` scaling and does not substitute for live Android WebView / Display Size testing on a physical device or AVD.

```js
export default defineConfig([
  globalIgnores(['dist']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      // Other configs...

      // Remove tseslint.configs.recommended and replace with this
      tseslint.configs.recommendedTypeChecked,
      // Alternatively, use this for stricter rules
      tseslint.configs.strictTypeChecked,
      // Optionally, add this for stylistic rules
      tseslint.configs.stylisticTypeChecked,

      // Other configs...
    ],
    languageOptions: {
      parserOptions: {
        project: ['./tsconfig.node.json', './tsconfig.app.json'],
        tsconfigRootDir: import.meta.dirname,
      },
      // other options...
    },
  },
])

```

You can also install [eslint-plugin-react-x](https://github.com/Rel1cx/eslint-react/tree/main/packages/plugins/eslint-plugin-react-x) and [eslint-plugin-react-dom](https://github.com/Rel1cx/eslint-react/tree/main/packages/plugins/eslint-plugin-react-dom) for React-specific lint rules:

```js
// eslint.config.js
import reactX from 'eslint-plugin-react-x'
import reactDom from 'eslint-plugin-react-dom'

export default defineConfig([
  globalIgnores(['dist']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      // Other configs...
      // Enable lint rules for React
      reactX.configs['recommended-typescript'],
      // Enable lint rules for React DOM
      reactDom.configs.recommended,
    ],
    languageOptions: {
      parserOptions: {
        project: ['./tsconfig.node.json', './tsconfig.app.json'],
        tsconfigRootDir: import.meta.dirname,
      },
      // other options...
    },
  },
])

```
