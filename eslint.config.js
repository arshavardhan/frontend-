import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import { defineConfig, globalIgnores } from 'eslint/config'

export default defineConfig([
  // teklozy-hackathon-landing is a separate prototype that is not deployed
  // with this site; it has its own package.json.
  globalIgnores(['dist', 'teklozy-hackathon-landing', '**/node_modules']),
  {
    files: ['**/*.{js,jsx}'],
    extends: [
      js.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      globals: globals.browser,
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
  },
  {
    // Server code (Vercel functions, shared handlers), build config, scripts
    // and tests run in Node.js.
    files: ['api/**/*.js', 'backend/**/*.{js,mjs}', 'scripts/**/*.{js,mjs}', 'test/**/*.mjs', 'vite.config.js', 'eslint.config.js'],
    languageOptions: {
      globals: { ...globals.node },
    },
  },
])
