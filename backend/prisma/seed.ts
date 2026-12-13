import { PrismaPg } from '@prisma/adapter-pg';

import { PrismaClient } from '../src/generated/prisma/client';

interface SeedProduct {
  sku: string;
  name: string;
  description: string;
  priceInCents: number;
  stock: number;
}

/** Varied stock on purpose: a sold-out item and a last unit exercise the stock rules in the UI */
export const SEED_PRODUCTS: readonly SeedProduct[] = [
  {
    sku: 'AUD-AURA-01',
    name: 'Audífonos inalámbricos Aura',
    description:
      'Cancelación activa de ruido, 40 horas de batería y carga rápida USB-C. Plegables y livianos.',
    priceInCents: 349_900_00,
    stock: 12
  },
  {
    sku: 'WCH-PULSE-02',
    name: 'Reloj inteligente Pulse',
    description:
      'Pantalla AMOLED de 1,4", GPS integrado, ritmo cardíaco y oxígeno en sangre. Resistente al agua.',
    priceInCents: 499_900_00,
    stock: 7
  },
  {
    sku: 'KBD-NOVA-75',
    name: 'Teclado mecánico Nova 75%',
    description:
      'Switches táctiles intercambiables en caliente, retroiluminación RGB y conexión Bluetooth o cable.',
    priceInCents: 289_900_00,
    stock: 1
  },
  {
    sku: 'MSE-ORBIT-01',
    name: 'Mouse ergonómico Orbit',
    description:
      'Diseño vertical que reduce la tensión de la muñeca, 6 botones y sensor de 4.000 DPI.',
    priceInCents: 119_900_00,
    stock: 25
  },
  {
    sku: 'SPK-DRIFT-10',
    name: 'Parlante portátil Drift',
    description:
      'Sonido 360°, 20 horas de reproducción y resistencia al agua IP67 para exteriores.',
    priceInCents: 189_900_00,
    stock: 0
  },
  {
    sku: 'PWB-VOLT-20',
    name: 'Power bank Volt 20.000 mAh',
    description: 'Carga dos dispositivos a la vez con 65 W por USB-C. Cabe en cualquier bolsillo.',
    priceInCents: 99_900_00,
    stock: 18
  }
];

/**
 * Idempotent: runs on every deploy. Existing products keep their stock (purchases must survive
 * a redeploy); only catalog copy and prices are refreshed.
 */
async function seed(): Promise<void> {
  const connectionString = process.env['DATABASE_URL'];
  if (!connectionString) {
    throw new Error('DATABASE_URL is required to seed');
  }
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
  try {
    for (const product of SEED_PRODUCTS) {
      const catalog = {
        name: product.name,
        description: product.description,
        imagePath: `/images/products/${product.sku.toLowerCase()}`,
        priceInCents: product.priceInCents
      };
      await prisma.product.upsert({
        where: { sku: product.sku },
        create: { sku: product.sku, ...catalog, stock: product.stock },
        update: catalog
      });
    }
    console.info(`Seeded ${SEED_PRODUCTS.length} products`);
  } finally {
    await prisma.$disconnect();
  }
}

seed().catch((error: unknown) => {
  console.error('Seed failed', error);
  process.exitCode = 1;
});
