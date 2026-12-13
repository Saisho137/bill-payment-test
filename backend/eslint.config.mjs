import js from '@eslint/js';
import prettier from 'eslint-config-prettier/flat';
import { createTypeScriptImportResolver } from 'eslint-import-resolver-typescript';
import { importX } from 'eslint-plugin-import-x';
import { defineConfig, globalIgnores } from 'eslint/config';
import tseslint from 'typescript-eslint';

/** Hexagonal boundaries: dependencies only point inwards (entry-points → application → domain) */
const layerZones = [
  {
    target: './src/contexts/*/domain/**',
    from: [
      './src/contexts/*/application/**',
      './src/contexts/*/infrastructure/**',
      './src/entry-points/**',
      './src/shared/infrastructure/**'
    ],
    message: 'The domain cannot depend on outer layers.'
  },
  {
    target: './src/contexts/*/application/**',
    from: [
      './src/contexts/*/infrastructure/**',
      './src/entry-points/**',
      './src/shared/infrastructure/**'
    ],
    message: 'Use cases depend on ports, never on adapters or HTTP.'
  },
  {
    target: './src/shared/domain/**',
    from: ['./src/shared/application/**', './src/shared/infrastructure/**', './src/contexts/**'],
    message: 'The shared kernel cannot depend on outer layers.'
  }
];

export default defineConfig(
  globalIgnores(['dist', 'coverage', 'src/generated']),
  js.configs.recommended,
  {
    files: ['**/*.ts'],
    extends: [tseslint.configs.recommendedTypeChecked, importX.flatConfigs.typescript],
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
        // Keeps value imports that Nest needs for decorator metadata (constructor injection)
        emitDecoratorMetadata: true,
        experimentalDecorators: true
      }
    },
    settings: {
      'import-x/resolver-next': [createTypeScriptImportResolver({ project: './tsconfig.json' })]
    },
    linterOptions: { reportUnusedDisableDirectives: 'error' },
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', ignoreRestSiblings: true }
      ],
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/consistent-type-imports': [
        'error',
        { prefer: 'type-imports', fixStyle: 'inline-type-imports' }
      ],
      '@typescript-eslint/no-import-type-side-effects': 'error',
      '@typescript-eslint/explicit-module-boundary-types': 'off',
      eqeqeq: ['error', 'always', { null: 'ignore' }],
      curly: ['error', 'all'],
      'no-console': ['warn', { allow: ['info', 'warn', 'error'] }],
      'import-x/no-duplicates': ['error', { 'prefer-inline': true }],
      'import-x/no-restricted-paths': ['error', { zones: layerZones }],
      'import-x/order': [
        'error',
        {
          groups: ['builtin', 'external', 'internal', 'parent', 'sibling', 'index'],
          'newlines-between': 'always',
          alphabetize: { order: 'asc', caseInsensitive: true }
        }
      ],
      'no-restricted-imports': 'off'
    }
  },
  {
    // Domain code stays framework-free
    files: ['src/contexts/*/domain/**/*.ts', 'src/shared/domain/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        { patterns: ['@nestjs/*', '@prisma/*', '**/generated/**', 'express'] }
      ]
    }
  },
  {
    files: ['**/*.spec.ts', 'test/**/*.ts'],
    rules: {
      // Tests may compose real adapters (in-memory cache, limiter) with the use cases they test
      'import-x/no-restricted-paths': 'off',
      '@typescript-eslint/unbound-method': 'off',
      '@typescript-eslint/no-unsafe-assignment': 'off',
      '@typescript-eslint/no-unsafe-member-access': 'off'
    }
  },
  {
    files: ['**/*.{js,mjs}'],
    extends: [tseslint.configs.disableTypeChecked],
    languageOptions: { globals: { process: 'readonly', module: 'writable' } }
  },
  prettier
);
