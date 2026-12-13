import { generateKeyPairSync, randomUUID } from 'node:crypto';

import type { Page, Request, Route } from '@playwright/test';
import { compactDecrypt, importPKCS8 } from 'jose';

/**
 * Stateful stand-in for our API and the payment gateway, wired with page.route: the smoke
 * tests exercise the real bundle in real browsers without a database or the sandbox.
 */
export const GATEWAY_URL = 'https://gateway.e2e.test/v1';

interface FakeProduct {
  readonly id: string;
  readonly sku: string;
  readonly name: string;
  readonly description: string;
  readonly priceInCents: number;
  stock: number;
}

interface FakeTransaction {
  readonly id: string;
  readonly number: number;
  readonly idempotencyKey: string;
  readonly product: FakeProduct;
  readonly quantity: number;
  readonly lastFour: string;
  readonly totalInCents: number;
  status: 'PENDING' | 'APPROVED' | 'DECLINED';
  polls: number;
}

const BASE_FEE = 350_000;
const DELIVERY_FEE = 900_000;
/** Same rule as the sandbox: 4242… approves, 4111… declines */
const DECLINED_CARD = '4111111111111111';

const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const PUBLIC_PEM = publicKey.export({ type: 'spki', format: 'pem' }).toString();
const PRIVATE_PEM = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();

const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

export class FakeBackend {
  readonly products: FakeProduct[] = [
    {
      id: '0193a1b2-0000-7000-8000-000000000001',
      sku: 'MSE-ORBIT-01',
      name: 'Mouse ergonómico Orbit',
      description: 'Diseño vertical, sensor de 4.000 DPI y conexión dual.',
      priceInCents: 119_900_00,
      stock: 25
    },
    {
      id: '0193a1b2-0000-7000-8000-000000000002',
      sku: 'KBD-NOVA-75',
      name: 'Teclado mecánico Nova 75%',
      description: 'Switches lineales, cuerpo de aluminio y retroiluminación.',
      priceInCents: 289_900_00,
      stock: 1
    },
    {
      id: '0193a1b2-0000-7000-8000-000000000003',
      sku: 'SPK-DRIFT-10',
      name: 'Parlante portátil Drift',
      description: 'Resistente al agua y 20 horas de batería.',
      priceInCents: 189_900_00,
      stock: 0
    }
  ];

  readonly transactions = new Map<string, FakeTransaction>();
  /** Every request body sent to our API, to prove card data never reaches it */
  readonly apiBodies: string[] = [];
  /** Card numbers the gateway received (decrypted from the JWE) */
  readonly tokenizedCards: string[] = [];

  async install(page: Page): Promise<void> {
    await page.route('**/api/v1/**', (route, request) => this.api(route, request));
    await page.route(`${GATEWAY_URL}/**`, (route, request) => this.gateway(route, request));
  }

  private async api(route: Route, request: Request): Promise<void> {
    const url = new URL(request.url());
    const path = url.pathname.replace(/^\/api\/v1/, '');
    const method = request.method();
    const body = request.postData();
    if (body) {
      this.apiBodies.push(body);
    }

    if (method === 'POST' && path === '/sessions') {
      return json(route, { expiresAt: new Date(Date.now() + 3_600_000).toISOString() }, 201);
    }
    if (method === 'GET' && path === '/products') {
      return json(route, this.products.map(toProduct));
    }
    if (method === 'GET' && path === '/checkout/quote') {
      const product = this.product(url.searchParams.get('productId'));
      return json(route, quote(product, Number(url.searchParams.get('quantity'))));
    }
    if (method === 'GET' && path === '/payment-gateway/acceptance-tokens') {
      return json(route, {
        acceptanceToken: `acc-${randomUUID()}`,
        acceptancePermalink: 'https://gateway.e2e.test/terms.pdf',
        personalAuthToken: `per-${randomUUID()}`,
        personalAuthPermalink: 'https://gateway.e2e.test/personal-data.pdf'
      });
    }
    if (method === 'GET' && path === '/payment-gateway/tokenization-key') {
      return json(route, { publicKey: PUBLIC_PEM });
    }
    if (method === 'POST' && path === '/customers') {
      return json(route, { id: randomUUID() }, 201);
    }
    if (method === 'POST' && path === '/transactions') {
      return json(route, this.createTransaction(request), 201);
    }
    if (method === 'GET' && path === '/transactions') {
      const key = await request.headerValue('idempotency-key');
      const found = [...this.transactions.values()].find((tx) => tx.idempotencyKey === key);
      return found ? json(route, toTransaction(found)) : json(route, { status: 404 }, 404);
    }
    const byId = /^\/transactions\/([\w-]+)$/.exec(path);
    if (method === 'GET' && byId) {
      const tx = this.transactions.get(byId[1] ?? '');
      return tx ? json(route, toTransaction(this.poll(tx))) : json(route, { status: 404 }, 404);
    }
    return json(route, { status: 404, code: 'NOT_FOUND', detail: path }, 404);
  }

  private async gateway(route: Route, request: Request): Promise<void> {
    const { payload } = request.postDataJSON() as { payload?: string };
    if (!payload) {
      // The bundle must always encrypt the card (JWE) when the key is available
      return json(route, { error: { reason: 'Plain card data rejected by the fake' } }, 422);
    }
    const { plaintext } = await compactDecrypt(
      payload,
      await importPKCS8(PRIVATE_PEM, 'RSA-OAEP-256')
    );
    const card = JSON.parse(new TextDecoder().decode(plaintext)) as { number: string };
    this.tokenizedCards.push(card.number);
    return json(
      route,
      {
        data: {
          id: `tok_e2e_${card.number.slice(-4)}_${randomUUID()}`,
          brand: 'VISA',
          last_four: card.number.slice(-4)
        }
      },
      201
    );
  }

  private createTransaction(request: Request): ReturnType<typeof toTransaction> {
    const key = request.headers()['idempotency-key'] ?? '';
    const existing = [...this.transactions.values()].find((tx) => tx.idempotencyKey === key);
    if (existing) {
      return toTransaction(existing);
    }
    const body = request.postDataJSON() as {
      productId: string;
      quantity: number;
      payment: { cardToken: string; lastFour: string };
    };
    const product = this.product(body.productId);
    const tx: FakeTransaction = {
      id: randomUUID(),
      number: this.transactions.size + 1,
      idempotencyKey: key,
      product,
      quantity: body.quantity,
      lastFour: body.payment.lastFour,
      totalInCents: quote(product, body.quantity).totalInCents,
      status: 'PENDING',
      polls: 0
    };
    this.transactions.set(tx.id, tx);
    return toTransaction(tx);
  }

  /** The gateway answers asynchronously: the second poll sees the final status */
  private poll(tx: FakeTransaction): FakeTransaction {
    tx.polls += 1;
    if (tx.status === 'PENDING' && tx.polls >= 2) {
      tx.status = tx.lastFour === DECLINED_CARD.slice(-4) ? 'DECLINED' : 'APPROVED';
      if (tx.status === 'APPROVED') {
        tx.product.stock -= tx.quantity;
      }
    }
    return tx;
  }

  private product(id: string | null): FakeProduct {
    const product = this.products.find((candidate) => candidate.id === id);
    if (!product) {
      throw new Error(`Unknown product ${id}`);
    }
    return product;
  }
}

const toProduct = (product: FakeProduct) => ({
  id: product.id,
  sku: product.sku,
  name: product.name,
  description: product.description,
  imagePath: `/images/products/${product.sku.toLowerCase()}`,
  priceInCents: product.priceInCents,
  currency: 'COP',
  availableUnits: product.stock
});

function quote(product: FakeProduct, quantity: number) {
  const productAmountInCents = product.priceInCents * quantity;
  return {
    productId: product.id,
    quantity,
    unitPriceInCents: product.priceInCents,
    productAmountInCents,
    baseFeeInCents: BASE_FEE,
    deliveryFeeInCents: DELIVERY_FEE,
    totalInCents: productAmountInCents + BASE_FEE + DELIVERY_FEE,
    currency: 'COP'
  };
}

function toTransaction(tx: FakeTransaction) {
  const amounts = quote(tx.product, tx.quantity);
  return {
    id: tx.id,
    number: tx.number,
    status: tx.status,
    statusReason: tx.status === 'DECLINED' ? 'Fondos insuficientes' : null,
    productId: tx.product.id,
    quantity: tx.quantity,
    amounts: {
      unitPriceInCents: amounts.unitPriceInCents,
      productAmountInCents: amounts.productAmountInCents,
      baseFeeInCents: amounts.baseFeeInCents,
      deliveryFeeInCents: amounts.deliveryFeeInCents,
      totalInCents: amounts.totalInCents
    },
    currency: 'COP',
    card: { brand: 'VISA', lastFour: tx.lastFour },
    installments: 1,
    delivery: {
      id: `d-${tx.id}`,
      status:
        tx.status === 'APPROVED' ? 'ASSIGNED' : tx.status === 'PENDING' ? 'PENDING' : 'CANCELLED',
      city: 'Medellín',
      region: 'Antioquia',
      recipient: 'Ana P.'
    },
    createdAt: new Date().toISOString(),
    finalizedAt: tx.status === 'PENDING' ? null : new Date().toISOString()
  };
}
