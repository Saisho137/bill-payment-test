/**
 * Jest (required by the brief) instead of Vitest. SWC compiles TS/TSX to CommonJS for Jest;
 * the custom environment is jsdom plus Node's native fetch API, used by RTK Query.
 * @type {import('jest').Config}
 */
const config = {
  testEnvironment: '<rootDir>/test/jsdom-with-fetch.environment.cjs',
  setupFilesAfterEnv: ['<rootDir>/test/setup.ts'],
  transform: {
    '^.+\\.(t|j)sx?$': [
      '@swc/jest',
      {
        jsc: {
          parser: { syntax: 'typescript', tsx: true },
          transform: { react: { runtime: 'automatic' } },
          target: 'es2023'
        },
        module: { type: 'commonjs' }
      }
    ]
  },
  moduleNameMapper: {
    // import.meta.env only exists in Vite: the one module that reads it is replaced in tests
    '^@/infrastructure/config/env$': '<rootDir>/test/env.stub.ts',
    '\\.module\\.css$': 'identity-obj-proxy',
    '\\.css$': '<rootDir>/test/style.stub.cjs',
    '^@/(.*)$': '<rootDir>/src/$1'
  },
  // jose ships ESM only: let SWC compile it to CommonJS like the rest of the code
  transformIgnorePatterns: ['/node_modules/(?!jose/)'],
  testMatch: ['<rootDir>/src/**/*.spec.{ts,tsx}'],
  clearMocks: true,
  restoreMocks: true,
  coverageProvider: 'v8',
  collectCoverageFrom: [
    'src/**/*.{ts,tsx}',
    '!src/**/*.spec.{ts,tsx}',
    '!src/**/index.ts',
    // Entry point and the only module touching import.meta.env (replaced in tests)
    '!src/app/main.tsx',
    '!src/infrastructure/config/env.ts',
    '!src/**/*.d.ts'
  ],
  coverageReporters: ['text', 'text-summary', 'lcov', 'json-summary'],
  coverageThreshold: {
    global: { lines: 85, statements: 85, functions: 85, branches: 80 }
  }
};

export default config;
