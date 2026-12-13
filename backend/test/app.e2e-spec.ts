import { afterAll, beforeAll, describe, expect, it, jest } from '@jest/globals';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';

import { AppModule } from '../src/app.module';
import { configureApp } from '../src/configure-app';
import { PRODUCT_REPOSITORY } from '../src/contexts/products/domain/product.repository';
import { PrismaService } from '../src/shared/infrastructure/prisma/prisma.service';

import { aProduct } from './builders/product.builder';
import { InMemoryProductRepository } from './fakes/in-memory-product.repository';

const BASE_ENV = {
  NODE_ENV: 'test',
  LOG_LEVEL: 'silent',
  DATABASE_URL: 'postgresql://unused:unused@localhost:1/unused'
};

const prismaStub = {
  $queryRaw: jest.fn(() => Promise.resolve([1])),
  $connect: jest.fn(),
  $disconnect: jest.fn(),
  onModuleInit: jest.fn(),
  onModuleDestroy: jest.fn()
};

/** The real AppModule and HTTP pipeline, with the database replaced by test doubles */
async function createApp(
  env: Record<string, string>,
  repository = new InMemoryProductRepository([aProduct()])
): Promise<NestExpressApplication> {
  // ConfigModule reads process.env when the testing module compiles
  Object.assign(process.env, BASE_ENV, env);
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(PrismaService)
    .useValue(prismaStub)
    .overrideProvider(PRODUCT_REPOSITORY)
    .useValue(repository)
    .compile();
  const app = configureApp(moduleRef.createNestApplication<NestExpressApplication>());
  await app.init();
  return app;
}

describe('HTTP API (e2e)', () => {
  const product = aProduct();
  let app: NestExpressApplication;

  beforeAll(async () => {
    app = await createApp({ CORS_ORIGINS: 'http://localhost:5173' });
  });

  afterAll(async () => {
    await app.close();
  });

  describe('GET /api/v1/products', () => {
    it('lists the catalog without internal stock fields', async () => {
      const response = await request(app.getHttpServer()).get('/api/v1/products').expect(200);

      expect(response.body).toEqual([
        {
          id: product.id,
          sku: product.sku,
          name: product.name,
          description: product.description,
          imagePath: product.imagePath,
          priceInCents: product.priceInCents,
          currency: 'COP',
          availableUnits: 8
        }
      ]);
    });

    it('adds security, correlation and rate-limit headers', async () => {
      const response = await request(app.getHttpServer())
        .get('/api/v1/products')
        .set('X-Request-Id', 'e2e-request-0001')
        .expect(200);

      expect(response.headers).toMatchObject({
        'x-request-id': 'e2e-request-0001',
        'x-content-type-options': 'nosniff',
        'x-frame-options': 'DENY',
        'content-security-policy': "default-src 'none';frame-ancestors 'none'",
        'x-ratelimit-limit-ip': '300',
        'x-ratelimit-limit-session': '60'
      });
      expect(response.headers['x-powered-by']).toBeUndefined();
    });

    it('allows the configured development origin through CORS', async () => {
      const response = await request(app.getHttpServer())
        .get('/api/v1/products')
        .set('Origin', 'http://localhost:5173')
        .expect(200);

      expect(response.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    });
  });

  describe('GET /api/v1/products/:id', () => {
    it('returns one product', async () => {
      const response = await request(app.getHttpServer())
        .get(`/api/v1/products/${product.id}`)
        .expect(200);

      expect(response.body).toMatchObject({ id: product.id, availableUnits: 8 });
    });

    it('answers 404 problem+json for an unknown product', async () => {
      const unknownId = '0193a1b2-0000-7000-8000-00000000dead';
      const response = await request(app.getHttpServer())
        .get(`/api/v1/products/${unknownId}`)
        .expect(404)
        .expect('Content-Type', /application\/problem\+json/);

      expect(response.body).toMatchObject({
        status: 404,
        code: 'PRODUCT_NOT_FOUND',
        instance: `/api/v1/products/${unknownId}`
      });
      expect(response.body.traceId).toBe(response.headers['x-request-id']);
    });

    it('answers 400 for a malformed id', async () => {
      const response = await request(app.getHttpServer()).get('/api/v1/products/abc').expect(400);

      expect(response.body).toMatchObject({ code: 'BAD_REQUEST' });
    });
  });

  it('GET /api/v1/products/:id/stock returns the stock breakdown', async () => {
    const response = await request(app.getHttpServer())
      .get(`/api/v1/products/${product.id}/stock`)
      .expect(200);

    expect(response.body).toEqual({ productId: product.id, stock: 10, reserved: 2, available: 8 });
  });

  it('unknown routes are problem+json too', async () => {
    const response = await request(app.getHttpServer()).get('/api/v1/nope').expect(404);

    expect(response.body).toMatchObject({ status: 404, code: 'NOT_FOUND' });
  });

  describe('health', () => {
    it('GET /api/health is up', async () => {
      await request(app.getHttpServer()).get('/api/health').expect(200, {
        status: 'ok',
        info: {},
        error: {},
        details: {}
      });
    });

    it('GET /api/health/ready checks the database', async () => {
      const response = await request(app.getHttpServer()).get('/api/health/ready').expect(200);

      expect(response.body.details).toEqual({ database: { status: 'up' } });
    });
  });

  describe('Swagger', () => {
    it('serves the OpenAPI document', async () => {
      const response = await request(app.getHttpServer()).get('/api/docs/openapi.json').expect(200);

      expect(Object.keys((response.body as { paths: object }).paths)).toEqual(
        expect.arrayContaining(['/api/v1/products', '/api/v1/products/{id}', '/api/health'])
      );
    });

    it('serves the UI with a CSP that allows its own assets', async () => {
      const response = await request(app.getHttpServer()).get('/api/docs/').expect(200);

      expect(response.headers['content-security-policy']).toContain(
        "style-src 'self' 'unsafe-inline'"
      );
    });
  });
});

describe('Anonymous sessions (e2e)', () => {
  let app: NestExpressApplication;

  beforeAll(async () => {
    app = await createApp({});
  });

  afterAll(async () => {
    await app.close();
  });

  const sessionCookie = (response: request.Response): string => {
    const header = response.headers['set-cookie'] as unknown as string[] | undefined;
    return (header?.[0] ?? '').split(';')[0] ?? '';
  };

  it('POST /api/v1/sessions sets an HttpOnly, SameSite=Strict cookie', async () => {
    const response = await request(app.getHttpServer()).post('/api/v1/sessions').expect(201);

    const [cookie] = response.headers['set-cookie'] as unknown as string[];
    expect(cookie).toMatch(
      /^sid=[\w-]+\.\d+\.[\w-]+; Path=\/; Expires=.+; HttpOnly; SameSite=Strict$/
    );
    expect(new Date((response.body as { expiresAt: string }).expiresAt).getTime()).toBeGreaterThan(
      Date.now()
    );
  });

  it('keeps a valid session instead of issuing a new one', async () => {
    const created = await request(app.getHttpServer()).post('/api/v1/sessions').expect(201);

    const kept = await request(app.getHttpServer())
      .post('/api/v1/sessions')
      .set('Cookie', sessionCookie(created))
      .expect(200);

    expect(kept.headers['set-cookie']).toBeUndefined();
    expect(kept.body).toEqual(created.body);
  });
});

describe('Rate limiting (e2e)', () => {
  let app: NestExpressApplication;

  const newSession = async (): Promise<string> => {
    const response = await request(app.getHttpServer()).post('/api/v1/sessions').expect(201);
    const header = response.headers['set-cookie'] as unknown as string[];
    return header[0]?.split(';')[0] ?? '';
  };

  beforeAll(async () => {
    app = await createApp({
      RATE_LIMIT_IP_PER_MINUTE: '50',
      RATE_LIMIT_SESSION_PER_MINUTE: '2',
      RATE_LIMIT_SESSION_ISSUE_PER_10_MINUTES: '3'
    });
  });

  afterAll(async () => {
    await app.close();
    for (const key of Object.keys(process.env).filter((name) => name.startsWith('RATE_LIMIT_'))) {
      delete process.env[key];
    }
  });

  it('limits each session separately and answers 429 problem+json with Retry-After', async () => {
    const first = await newSession();
    const second = await newSession();
    const get = (cookie: string) =>
      request(app.getHttpServer()).get('/api/v1/products').set('Cookie', cookie);

    await get(first).expect(200);
    await get(first).expect(200);
    const limited = await get(first)
      .expect(429)
      .expect('Content-Type', /problem\+json/);
    // Another session from the same IP is not affected
    await get(second).expect(200);

    expect(limited.headers['retry-after']).toBe('60');
    expect(limited.body).toMatchObject({ status: 429, code: 'TOO_MANY_REQUESTS' });
  });

  it('limits how many sessions one IP can mint', async () => {
    // Two sessions were already minted by the previous test (limit: 3 per 10 minutes)
    await newSession();
    const response = await request(app.getHttpServer()).post('/api/v1/sessions').expect(429);

    expect(response.headers['retry-after']).toBe('600');
  });
});

describe('HTTP API behind CloudFront (e2e)', () => {
  const secret = 'v'.repeat(40);
  let app: NestExpressApplication;

  beforeAll(async () => {
    app = await createApp({ ORIGIN_VERIFY_SECRET: secret, CORS_ORIGINS: '' });
  });

  afterAll(async () => {
    await app.close();
    delete process.env['ORIGIN_VERIFY_SECRET'];
  });

  it('rejects requests that skip CloudFront', async () => {
    const response = await request(app.getHttpServer()).get('/api/v1/products').expect(403);

    expect(response.body).toMatchObject({ code: 'FORBIDDEN' });
  });

  it('serves requests carrying the origin secret', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/products')
      .set('X-Origin-Verify', secret)
      .expect(200);
  });
});

describe('HTTP API when the database fails (e2e)', () => {
  let app: NestExpressApplication;

  beforeAll(async () => {
    app = await createApp({}, new InMemoryProductRepository().simulateOutage());
  });

  afterAll(async () => {
    await app.close();
  });

  it('answers a generic 500 problem without internals', async () => {
    const response = await request(app.getHttpServer()).get('/api/v1/products').expect(500);

    expect(response.body).toMatchObject({ code: 'UNEXPECTED_ERROR' });
    expect(JSON.stringify(response.body)).not.toContain('ECONNREFUSED');
  });
});
