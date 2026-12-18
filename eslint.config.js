import js from '@eslint/js'
import prettier from 'eslint-config-prettier'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import { defineConfig, globalIgnores } from 'eslint/config'
import globals from 'globals'
import tseslint from 'typescript-eslint'

const restrict = (group, message) => ({
  'no-restricted-imports': ['error', { patterns: [{ group, message }] }],
})

export default defineConfig([
  globalIgnores(['**/out/', '**/release/', '**/dist/', '**/test-results/']),
  {
    files: ['**/*.{js,ts,tsx}'],
    extends: [js.configs.recommended, tseslint.configs.recommended],
    languageOptions: { globals: globals.node },
    // Taking a field out by naming it and keeping the rest is deliberate.
    rules: { '@typescript-eslint/no-unused-vars': ['error', { ignoreRestSiblings: true }] },
  },
  {
    files: ['apps/desktop/src/renderer/**/*.{ts,tsx}'],
    extends: [reactHooks.configs.flat.recommended, reactRefresh.configs.vite],
    languageOptions: { globals: globals.browser },
    rules: restrict(
      ['electron', 'node:*', '**/main/**', '**/preload/**'],
      'The renderer has no privileged access. Go through window.flitzer.',
    ),
  },
  {
    files: ['packages/contracts/src/**/*.ts'],
    ignores: ['**/*.test.ts'],
    rules: restrict(
      ['electron', 'node:*', 'react', '**/apps/**', '@flitzer/desktop*'],
      'Contracts must stay independent of any runtime or app.',
    ),
  },
  {
    files: ['packages/engine/src/**/*.ts'],
    rules: restrict(
      ['electron', 'react', '**/apps/**', '@flitzer/desktop*'],
      'The engine must run the same in the desktop, a CLI and a server.',
    ),
  },
  {
    files: ['packages/storage/src/**/*.ts'],
    rules: restrict(
      ['electron', 'react', '**/apps/**', '@flitzer/desktop*', '@flitzer/engine*'],
      'Storage takes its cipher from the caller and knows nothing about the app.',
    ),
  },
  {
    // Runs inside the QuickJS sandbox, not in Node.
    files: ['packages/sandbox/src/prelude.js'],
    languageOptions: { sourceType: 'script' },
    rules: { '@typescript-eslint/no-unused-expressions': 'off' },
  },
  {
    files: ['packages/sandbox/src/**/*.ts'],
    rules: restrict(
      [
        'electron',
        'react',
        'node:*',
        '**/apps/**',
        '@flitzer/desktop*',
        '@flitzer/engine*',
        '@flitzer/storage*',
      ],
      'The sandbox turns data into data and touches nothing else.',
    ),
  },
  {
    files: ['packages/interchange/src/**/*.ts'],
    rules: restrict(
      [
        'electron',
        'react',
        'node:*',
        '**/apps/**',
        '@flitzer/desktop*',
        '@flitzer/engine*',
        '@flitzer/storage*',
      ],
      'Converters turn text into data and data into text, so the interface can use them too.',
    ),
  },
  {
    files: ['packages/mock/src/**/*.ts'],
    rules: restrict(
      ['electron', 'react', '**/apps/**', '@flitzer/desktop*', '@flitzer/storage*'],
      'The mock server is given its routes by the caller.',
    ),
  },
  {
    files: ['packages/protocols/src/**/*.ts'],
    ignores: ['**/*.test.ts'],
    rules: restrict(
      ['electron', 'react', '**/apps/**', '@flitzer/desktop*', '@flitzer/storage*'],
      'The protocol clients are given what to open by the caller.',
    ),
  },
  prettier,
])
