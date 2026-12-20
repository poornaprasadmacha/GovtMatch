import js from '@eslint/js';
import globals from 'globals';

export default [
  { ignores: ['node_modules/**', '.local/**', '.wrangler/**', 'public/assets/**/*.min.js', 'public/assets/css/app.min.css'] },
  js.configs.recommended,
  {
    files: ['**/*.{js,mjs}'],
    languageOptions: { ecmaVersion: 'latest', sourceType: 'module', globals: { ...globals.node, ...globals.browser, ...globals.serviceworker } },
    rules: {
      'no-unused-vars': ['warn', { argsIgnorePattern: '^_', caughtErrors: 'none', varsIgnorePattern: '^_' }],
      'no-empty': ['error', { allowEmptyCatch: true }],
    },
  },
  { files: ['public/firebase-messaging-sw.js'], languageOptions: { sourceType: 'script' }, rules: { 'no-undef': 'off' } },
];
