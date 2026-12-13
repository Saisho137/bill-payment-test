import { UnexpectedError } from '../../../shared/domain/domain-error';
import { ok, Result, ResultAsync } from '../../../shared/domain/result';
import type { PrismaService } from '../../../shared/infrastructure/prisma/prisma.service';
import { Product } from '../domain/product.entity';
import type { ProductRepository } from '../domain/product.repository';

type ProductRow = Awaited<ReturnType<PrismaService['product']['findFirstOrThrow']>>;

/** Rows that break domain invariants mean corrupted data: surface them as unexpected */
const toDomain = (row: ProductRow): Result<Product, UnexpectedError> =>
  Product.create({
    id: row.id,
    sku: row.sku,
    name: row.name,
    description: row.description,
    imagePath: row.imagePath,
    priceInCents: row.priceInCents,
    currency: row.currency,
    stock: row.stock,
    reserved: row.reserved
  }).mapErr((error) => new UnexpectedError(`Corrupted product row ${row.id}`, error));

const databaseFailure =
  (message: string) =>
  (cause: unknown): UnexpectedError =>
    new UnexpectedError(message, cause);

export class PrismaProductRepository implements ProductRepository {
  constructor(private readonly prisma: PrismaService) {}

  findAll(): ResultAsync<Product[], UnexpectedError> {
    return ResultAsync.fromPromise(
      this.prisma.product.findMany({ orderBy: { name: 'asc' } }),
      databaseFailure('Failed to load products')
    ).andThen((rows) => Result.combine(rows.map(toDomain)));
  }

  findById(id: string): ResultAsync<Product | null, UnexpectedError> {
    return ResultAsync.fromPromise(
      this.prisma.product.findUnique({ where: { id } }),
      databaseFailure(`Failed to load product ${id}`)
    ).andThen((row) => (row ? toDomain(row) : ok(null)));
  }
}
