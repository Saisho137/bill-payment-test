/**
 * SWC strips types and keeps decorator metadata, which Nest DI needs (faster than ts-jest).
 * @type {import('jest').Config}
 */
module.exports = {
  testEnvironment: 'node',
  transform: {
    '^.+\\.ts$': [
      '@swc/jest',
      {
        jsc: {
          parser: { syntax: 'typescript', decorators: true },
          transform: { legacyDecorator: true, decoratorMetadata: true },
          target: 'es2023'
        },
        module: { type: 'commonjs' }
      }
    ]
  },
  testMatch: ['<rootDir>/src/**/*.spec.ts', '<rootDir>/test/**/*.e2e-spec.ts'],
  clearMocks: true,
  restoreMocks: true,
  coverageProvider: 'v8',
  collectCoverageFrom: [
    'src/**/*.ts',
    '!src/main.ts',
    '!src/generated/**',
    '!src/**/*.spec.ts',
    '!src/**/index.ts',
    // Type-only module (interfaces erase to nothing at runtime)
    '!src/shared/application/use-case.ts'
  ],
  coverageReporters: ['text', 'text-summary', 'lcov', 'json-summary'],
  coverageThreshold: {
    global: { lines: 85, statements: 85, functions: 85, branches: 80 }
  }
};
