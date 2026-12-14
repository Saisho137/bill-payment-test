import js from '@eslint/js';
import prettier from 'eslint-config-prettier/flat';
import { createTypeScriptImportResolver } from 'eslint-import-resolver-typescript';
import { importX } from 'eslint-plugin-import-x';
import jsxA11y from 'eslint-plugin-jsx-a11y-x';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import { defineConfig, globalIgnores } from 'eslint/config';
import globals from 'globals';
import tseslint from 'typescript-eslint';

/** Clean Architecture boundaries: inner layers never import outer ones */
const layerZones = [
  {
    target: './src/domain/**',
    from: [
      './src/app/**',
      './src/application/**',
      './src/infrastructure/**',
      './src/presentation/**',
      './src/shared/**'
    ],
    message: 'The domain is pure TypeScript: no state, I/O or UI.'
  },
  {
    target: './src/shared/ui/**',
    from: [
      './src/app/**',
      './src/application/**',
      './src/infrastructure/**',
      './src/presentation/**',
      './src/domain/**'
    ],
    message: 'The design system knows nothing about the business or the store.'
  },
  {
    target: './src/infrastructure/**',
    from: ['./src/app/**', './src/application/**', './src/presentation/**', './src/shared/ui/**'],
    message: 'Adapters only depend on the domain.'
  },
  {
    target: './src/application/**',
    from: ['./src/app/**', './src/presentation/**', './src/shared/ui/**'],
    message: 'State and use cases never depend on the UI or the composition root.'
  },
  {
    target: './src/presentation/**',
    from: ['./src/app/**'],
    message: 'The UI reaches the store through application hooks, not the composition root.'
  },
  {
    // Ports live in the domain; only the composition root picks the adapter that implements them
    target: ['./src/application/**', './src/presentation/**'],
    from: ['./src/infrastructure/gateway/**'],
    message: 'Depend on the CardTokenizer port (domain); src/app wires the gateway adapter.'
  }
];

export default defineConfig(
  globalIgnores(['dist', 'coverage']),
  js.configs.recommended,
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      tseslint.configs.recommendedTypeChecked,
      importX.flatConfigs.typescript,
      reactHooks.configs.flat['recommended-latest'],
      reactRefresh.configs.vite,
      jsxA11y.configs.strict
    ],
    languageOptions: {
      globals: globals.browser,
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname }
    },
    settings: {
      'import-x/resolver-next': [createTypeScriptImportResolver({ project: './tsconfig.app.json' })]
    },
    linterOptions: { reportUnusedDisableDirectives: 'error' },
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/consistent-type-imports': [
        'error',
        { prefer: 'type-imports', fixStyle: 'inline-type-imports' }
      ],
      '@typescript-eslint/no-import-type-side-effects': 'error',
      eqeqeq: ['error', 'always', { null: 'ignore' }],
      curly: ['error', 'all'],
      'no-console': ['warn', { allow: ['warn', 'error'] }],
      'import-x/no-duplicates': ['error', { 'prefer-inline': true }],
      'import-x/no-restricted-paths': ['error', { zones: layerZones }],
      'import-x/order': [
        'error',
        {
          groups: ['builtin', 'external', 'internal', 'parent', 'sibling', 'index'],
          pathGroups: [
            { pattern: '@/**', group: 'internal', position: 'after' },
            { pattern: './*.module.css', group: 'sibling', position: 'after' }
          ],
          'newlines-between': 'always',
          alphabetize: { order: 'asc', caseInsensitive: true }
        }
      ]
    }
  },
  {
    files: ['**/*.spec.{ts,tsx}', 'test/**/*.{ts,tsx}'],
    rules: {
      // Integration tests compose the whole app (store, router) like the composition root does
      'import-x/no-restricted-paths': 'off',
      '@typescript-eslint/unbound-method': 'off',
      'react-refresh/only-export-components': 'off'
    }
  },
  {
    // Playwright runs in Node; its fixtures' `use` callback is not a React hook
    files: ['e2e/**/*.ts', 'playwright.config.ts'],
    languageOptions: { globals: globals.node },
    rules: {
      'react-hooks/rules-of-hooks': 'off',
      'import-x/no-restricted-paths': 'off'
    }
  },
  {
    files: ['**/*.{js,cjs}'],
    extends: [tseslint.configs.disableTypeChecked],
    languageOptions: { globals: { ...globals.node } }
  },
  {
    // Classic scripts served as-is to the browser
    files: ['public/**/*.js'],
    languageOptions: { sourceType: 'script', globals: { ...globals.browser } }
  },
  prettier
);
