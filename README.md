# bill-payment-test

Mobile-first checkout demo: a product catalog where customers pay with a credit card through a third-party payment gateway sandbox, with stock, customers, transactions and deliveries handled by a NestJS API.

> Work in progress. The implementation plan lives in [`.claude/plans/implementation-plan.md`](.claude/plans/implementation-plan.md).

## Stack

- **Frontend:** React + Vite + TypeScript, Redux Toolkit (RTK Query), CSS Modules, Jest.
- **Backend:** NestJS (hexagonal architecture, railway-oriented programming), Prisma, PostgreSQL, Jest.
- **Infrastructure:** AWS (CloudFront, S3, EC2, RDS) with Terraform, GitHub Actions CI/CD.
