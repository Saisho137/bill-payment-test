import { defineConfig, env } from 'prisma/config';

// Prisma 7 no longer reads .env by itself; production gets real environment variables
try {
  process.loadEnvFile();
} catch {
  // no .env file: rely on the environment
}

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    // The seed is compiled with the app (`npm run build`), so dev and the container run the same JS
    seed: 'node dist/prisma/seed.js'
  },
  datasource: {
    url: env('DATABASE_URL')
  }
});
