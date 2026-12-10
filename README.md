# bill-payment-test

[![CI](https://github.com/Saisho137/bill-payment-test/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/Saisho137/bill-payment-test/actions/workflows/ci.yml)

Mobile-first checkout demo: a product catalog where customers pay with a credit card through a third-party payment gateway sandbox, with stock, customers, transactions and deliveries handled by a NestJS API.

> Work in progress. The implementation plan lives in [`.claude/plans/implementation-plan.md`](.claude/plans/implementation-plan.md).

## Stack

- **Frontend:** React + Vite + TypeScript, Redux Toolkit (RTK Query), CSS Modules, Jest.
- **Backend:** NestJS (hexagonal architecture, railway-oriented programming), Prisma, PostgreSQL, Jest.
- **Infrastructure:** AWS (CloudFront, S3, EC2, RDS) with Terraform, GitHub Actions CI/CD.

## Getting started

Requirements: Node 24 and npm 11 (pinned in `package.json` via `devEngines` and Volta) and Docker.

```bash
npm install            # root tooling: Prettier, commitlint, husky hooks
docker compose up -d   # local PostgreSQL
```

### Repository conventions

- [Conventional Commits](https://www.conventionalcommits.org/), enforced by commitlint (`commit-msg` hook and CI).
- One branch and one pull request per feature; `main` only receives merged PRs.
- `pre-commit` formats staged files and runs the brand guard; `pre-push` runs `npm run prepush`.
- Brand guard: `scripts/brand-guard.sh` blocks a forbidden term in tracked files and commit messages. The term is read from the `BRAND_GUARD_PATTERN` secret in CI or from the gitignored `.brand-guard.local` file locally.
