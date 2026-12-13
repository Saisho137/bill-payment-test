import { expect, test as base, type Locator, type Page } from '@playwright/test';

import { FakeBackend } from './fake-backend';

const APPROVED_CARD = '4242424242424242';
const DECLINED_CARD = '4111111111111111';

/**
 * Every test gets a fresh fake backend and fails on any console error or uncaught exception:
 * a CSP violation (the preview server sends the production CSP) shows up as a console error.
 */
const test = base.extend<{ backend: FakeBackend }>({
  backend: async ({ page }, use) => {
    const problems: string[] = [];
    page.on('console', (message) => {
      if (message.type() === 'error') {
        problems.push(message.text());
      }
    });
    page.on('pageerror', (error) => problems.push(error.message));
    const backend = new FakeBackend();
    await backend.install(page);
    await use(backend);
    expect(problems, 'console errors or CSP violations').toEqual([]);
  }
});

const productCard = (page: Page, name: string): Locator => page.getByRole('article', { name });

async function fillDetails(page: Page, card: string): Promise<void> {
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await dialog.getByLabel('Correo electrónico').fill('ana.perez@example.com');
  await dialog.getByLabel('Nombre completo').fill('Ana Pérez');
  await dialog.getByLabel('Celular').fill('3001234567');
  await dialog.getByLabel('Número de documento').fill('1020304050');
  await dialog.getByLabel('Dirección').fill('Calle 10 # 43-12');
  await dialog.getByLabel('Ciudad').fill('Medellín');
  await dialog.getByLabel('Departamento').selectOption('Antioquia');
  await dialog.getByLabel('Número de la tarjeta').fill(card);
  await dialog.getByLabel('Nombre en la tarjeta').fill('ANA PEREZ');
  await dialog.getByLabel('Vencimiento').fill('1229');
  await dialog.getByLabel('Código de seguridad').fill('123');
  await dialog.getByRole('button', { name: 'Continuar al resumen' }).click();
  await expect(page).toHaveURL(/\/summary$/);
}

async function acceptAndPay(page: Page): Promise<void> {
  const sheet = page.getByRole('dialog');
  await sheet.getByRole('checkbox', { name: /términos/ }).check();
  await sheet.getByRole('checkbox', { name: /datos personales/ }).check();
  await sheet.getByRole('button', { name: /^Pagar/ }).click();
  await expect(page).toHaveURL(/\/checkout\/status\//);
}

test('buys two units and sees the stock drop when back in the store', async ({ page, backend }) => {
  await page.goto('/');
  const mouse = productCard(page, 'Mouse ergonómico Orbit');
  await expect(mouse.getByText('25 disponibles')).toBeVisible();

  await mouse.getByRole('button', { name: /Agregar una unidad/ }).click();
  await mouse.getByRole('button', { name: 'Pagar con tarjeta de crédito' }).click();
  await fillDetails(page, APPROVED_CARD);
  await expect(page.getByText('Total a pagar')).toBeVisible();
  await acceptAndPay(page);

  await expect(page.getByRole('heading', { level: 1 })).toHaveText('¡Listo! Tu pago fue aprobado');
  await page.getByRole('button', { name: 'Volver a la tienda' }).click();
  await expect(
    productCard(page, 'Mouse ergonómico Orbit').getByText('23 disponibles')
  ).toBeVisible();

  // PCI scope: the card went encrypted to the gateway and never reached our API
  expect(backend.tokenizedCards).toEqual([APPROVED_CARD]);
  expect(backend.apiBodies.join('\n')).not.toContain(APPROVED_CARD);
  expect(backend.apiBodies.join('\n')).not.toContain('"cvc"');
});

test('keeps the summary after a reload and reports a declined payment', async ({
  page,
  backend
}) => {
  await page.goto('/');
  await productCard(page, 'Teclado mecánico Nova 75%')
    .getByRole('button', { name: 'Pagar con tarjeta de crédito' })
    .click();
  await fillDetails(page, DECLINED_CARD);

  await page.reload();
  await expect(page.getByText('Total a pagar')).toBeVisible();
  // The card number is gone after the reload: only the gateway token and last four remain
  expect(
    await page.evaluate(
      () => JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage })
    )
  ).not.toContain(DECLINED_CARD);
  await acceptAndPay(page);

  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Tu pago no fue aprobado');
  await page.getByRole('button', { name: 'Volver a la tienda' }).click();
  await expect(
    productCard(page, 'Teclado mecánico Nova 75%').getByText('1 disponible', { exact: true })
  ).toBeVisible();
  expect(backend.transactions.size).toBe(1);
});

test('does not sell a sold-out product', async ({ page, backend }) => {
  await page.goto('/');
  const speaker = productCard(page, 'Parlante portátil Drift');

  await expect(speaker.getByText('Agotado')).toBeVisible();
  await expect(speaker.getByRole('button', { name: 'Sin unidades disponibles' })).toBeDisabled();
  expect(backend.transactions.size).toBe(0);
});
