import { UnexpectedError } from '../../../shared/domain/domain-error';
import { ok, type Result, ResultAsync } from '../../../shared/domain/result';
import { isUniqueViolation } from '../../../shared/infrastructure/prisma/prisma-errors';
import type { PrismaService } from '../../../shared/infrastructure/prisma/prisma.service';
import { Customer } from '../domain/customer.entity';
import { EmailAlreadyRegisteredError } from '../domain/customer.errors';
import type { CustomerRepository } from '../domain/customer.repository';

type CustomerRow = Awaited<ReturnType<PrismaService['customer']['findFirstOrThrow']>>;

const toDomain = (row: CustomerRow): Result<Customer, UnexpectedError> =>
  Customer.create(row).mapErr(
    (error) => new UnexpectedError(`Corrupted customer row ${row.id}`, error)
  );

const orNull = (row: CustomerRow | null): Result<Customer | null, UnexpectedError> =>
  row ? toDomain(row) : ok(null);

export class PrismaCustomerRepository implements CustomerRepository {
  constructor(private readonly prisma: PrismaService) {}

  findById(id: string): ResultAsync<Customer | null, UnexpectedError> {
    return ResultAsync.fromPromise(
      this.prisma.customer.findUnique({ where: { id } }),
      (cause) => new UnexpectedError('Failed to load customer', cause)
    ).andThen(orNull);
  }

  findByEmail(email: string): ResultAsync<Customer | null, UnexpectedError> {
    return ResultAsync.fromPromise(
      this.prisma.customer.findUnique({ where: { email } }),
      (cause) => new UnexpectedError('Failed to load customer by email', cause)
    ).andThen(orNull);
  }

  create(customer: Customer): ResultAsync<Customer, EmailAlreadyRegisteredError | UnexpectedError> {
    return ResultAsync.fromPromise(
      this.prisma.customer.create({
        data: {
          id: customer.id,
          email: customer.email,
          fullName: customer.fullName,
          phone: customer.phone,
          legalIdType: customer.legalIdType,
          legalId: customer.legalId
        }
      }),
      (cause): EmailAlreadyRegisteredError | UnexpectedError =>
        isUniqueViolation(cause)
          ? new EmailAlreadyRegisteredError()
          : new UnexpectedError('Failed to create customer', cause)
    ).andThen(toDomain);
  }
}
