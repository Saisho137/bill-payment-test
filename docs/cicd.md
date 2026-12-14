# CI/CD and repository conventions

How code gets from a laptop to production: local hooks, pull request checks, branch protection, the deploy pipeline, the power switch, and where every variable and secret comes from. The AWS side of the deploy is described in [infrastructure.md](infrastructure.md).

## Overview

```mermaid
flowchart LR
  dev["Local commit"] -- "pre-commit: brand guard<br/>commit-msg: commitlint" --> push
  push["git push"] -- "pre-push: npm run prepush" --> pr["Pull request"]
  pr -- "ci.yml: 5 required checks" --> main["main (protected)"]
  main -- "cd.yml (backend/ or frontend/ changed)" --> prod["AWS: images, deploy, SPA"]
  owner["Owner"] -- "infra-power.yml + approval" --> power["Compute on / off"]
```

Every phase of the project was one branch and one pull request (see the [implementation plan](../.claude/plans/implementation-plan.md)); merges are "Rebase and merge", so `main` has a linear history of conventional commits.

## Local guardrails (husky)

| Hook         | Runs                                                                                                | Why there                                                                                                                                          |
| ------------ | --------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pre-commit` | [`scripts/brand-guard.sh`](../scripts/brand-guard.sh) over the index                                | A forbidden term that gets committed lives in history forever; everything else can be fixed before pushing                                         |
| `commit-msg` | commitlint ([`commitlint.config.mjs`](../commitlint.config.mjs)) and the brand guard on the message | Conventional commits, subject under 40 characters, warning on unknown scopes (`frontend`, `backend`, `infra`, `ci`, `deps`, `repo`, `docs`, `e2e`) |
| `pre-push`   | Refuses a dirty working tree, then `npm run prepush`, then refuses if prepush changed files         | Validates exactly what is pushed: Prettier (fix), brand guard, then per app `lint:fix`, `typecheck`, `test:cov`, `build`                           |

Because formatting is fixed and verified before every push, CI does not run Prettier again. The hooks are installed by `npm install` at the root (`prepare: husky`).

**Brand guard.** The test forbids the payment provider's name in the public repository. The pattern itself is never committed: it lives in a gitignored `.brand-guard.local` locally and in the `BRAND_GUARD_PATTERN` repository secret in CI. The script checks tracked file names and file contents (`git grep --cached`, lockfiles excluded) and, in message mode, a commit message. Locally, without the file, it warns and skips; in CI a missing pattern fails the job, except for Dependabot runs, which get no secrets.

## Continuous integration: [`ci.yml`](../.github/workflows/ci.yml)

Triggers: every pull request and every push to `main`. A new push to a pull request cancels its previous run; runs on `main` always finish. Default token permissions are `contents: read`.

| Job (required check name)                      | What it does                                                                                                                                                                                                                                                                                                                                                               |
| ---------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Repo · Commits · Brand guard**               | Full-history checkout; commitlint over every commit of the PR (`base..head`); brand guard over files; brand guard over every commit message of the PR (skipped for Dependabot)                                                                                                                                                                                             |
| **Backend · Lint · Typecheck · Test · Build**  | `npm ci`; `npm audit --omit=dev --audit-level=high` (fails on high/critical in what ships); `prisma generate`; ESLint (type-aware); `tsc`; Jest with coverage and thresholds; coverage table in the job summary and `lcov.info` as an artifact; `nest build`; builds both Docker targets (`migrator` and `api`), so a broken Dockerfile fails the PR instead of the deploy |
| **Frontend · Lint · Typecheck · Test · Build** | `npm ci`; `npm audit`; ESLint; `tsc -b`; Jest with coverage; summary and artifact; `vite build`                                                                                                                                                                                                                                                                            |
| **Frontend · E2E smoke (5 browsers)**          | Installs Chromium, Firefox and WebKit with system deps; Playwright against the production build under the production CSP, in five projects (iPhone SE WebKit, Pixel 7 Chromium, desktop Chrome, Firefox, Safari); uploads the HTML report on failure                                                                                                                       |
| **Infra · Terraform fmt · validate**           | Terraform 1.17.3; `fmt -check -recursive`; `init -backend=false` and `validate` for `infra` and `infra/bootstrap` (no credentials needed: syntax, types and provider schemas)                                                                                                                                                                                              |

Shared practices in every workflow:

- **Actions pinned by commit SHA** with the version as a comment (`actions/checkout@<sha> # v7.0.1`); Dependabot bumps both.
- **Exact toolchain.** Node comes from `package.json#volta` via `node-version-file`, and npm is installed at the exact pinned version, because `devEngines` rejects anything outside `>=11.10 <12`.
- **`timeout-minutes` on every job**, `npm ci` (lockfile only), npm cache keyed on each app's lockfile.
- **No untrusted input in shell.** Expressions are passed to `run:` steps through `env:`, never interpolated into the script.

## Branch protection on `main`

Configured in the repository settings (classic branch protection):

| Setting                 | Value                                                                          |
| ----------------------- | ------------------------------------------------------------------------------ |
| Pull request required   | yes (0 approvals: single-author project, the checks are the gate)              |
| Required status checks  | the five CI jobs above, **strict** (the branch must be up to date with `main`) |
| Linear history          | required (rebase merges, no merge commits)                                     |
| Conversation resolution | required                                                                       |
| Force pushes / deletion | blocked                                                                        |
| Applies to admins       | yes (`enforce_admins`), so the owner cannot bypass it either                   |

Repository security settings: secret scanning and push protection are on (a pushed credential is blocked before it lands).

## Continuous delivery: [`cd.yml`](../.github/workflows/cd.yml)

Triggers: push to `main` that touches `backend/**` or `frontend/**` (Markdown excluded) or the workflow itself, plus manual `workflow_dispatch`. Docs, Terraform and tooling changes do not redeploy. Concurrency group `aws-deploy`, shared with the power switch and never cancelled: a deploy never overlaps another deploy or a power cycle.

```mermaid
sequenceDiagram
  participant GH as GitHub Actions
  participant GHCR
  participant SSM as SSM Parameter Store
  participant EC2 as EC2 instance
  participant S3
  participant CF as CloudFront

  GH->>GHCR: build + push migrator, then api (shared buildx cache)
  GH->>SSM: put images/api, images/migrator (by digest)
  GH->>EC2: find running instance tagged Project + Role=api
  alt demo on
    GH->>EC2: SendCommand kiosko-checkout-deploy
    EC2->>GHCR: pull by digest
    EC2-->>GH: Success / Failed (polled every 5 s, up to 10 min)
    GH->>CF: smoke GET /api/health/ready
  else demo off
    GH-->>GH: summary "images recorded, nothing to restart"
  end
  GH->>GH: npm ci + vite build (gateway URL and public key from secrets)
  GH->>S3: sync assets (immutable), other files (1 h), index.html (no-cache)
  GH->>CF: invalidate /*
```

Jobs:

1. **Images · Build · Push** (`packages: write`, no AWS access): Buildx builds the `migrator` target and then the `api` target of [`backend/Dockerfile`](../backend/Dockerfile); both share stages, so the second build reuses the first's GitHub Actions cache. Images are tagged with the commit SHA and labelled with `org.opencontainers.image.source`, which links the GHCR package to the repository. The job outputs **digest** references (`…/api@sha256:…`): a tag can be moved, a digest cannot, so the instance runs exactly what CI built.
2. **Backend · Deploy** (environment `production`, `id-token: write`): assumes the CD role with OIDC; records both digests in SSM (also while the demo is off, so the next power-on deploys them); looks for a running instance by tags; if there is one, runs the deploy document, polls the invocation, prints its output and fails unless it is `Success`; then a smoke test through CloudFront with retries. The deploy script itself rolls back to the previous image if the new one is not healthy (see [infrastructure.md](infrastructure.md#the-deploy-script)).
3. **Frontend · Deploy** (environment `production`, needs the backend job, so the SPA never ships ahead of the API it calls): builds with the two `VITE_` secrets, uploads to S3 in three passes (hashed assets immutable for a year, other public files for an hour with `--delete`, `index.html` with `no-cache`), and invalidates CloudFront.

### What happens to a deploy while the demo is off

The CD still builds and pushes both images, records their digests in SSM and publishes the SPA; it skips the instance steps because there is no running instance, and says so in the job summary. Nothing is lost: when the power switch turns the compute on, the new instance's first boot runs the same deploy script with those recorded digests. Deploys never turn the compute on, only the switch does.

## Power switch: [`infra-power.yml`](../.github/workflows/infra-power.yml)

Manual only (`workflow_dispatch` with a required `on`/`off` choice). It runs in the `infra` environment, which only allows `main` and requires the owner's approval before the job gets any credentials. Steps: Terraform 1.17.3, OIDC as the power role, `terraform init` with the state bucket from a variable, `terraform apply -auto-approve` with `TF_VAR_compute_enabled` set from the input. When switching on it waits up to 15 minutes for `/api/health/ready` through CloudFront. It shares the `aws-deploy` concurrency group with the CD. The role it uses and its limits are in [infrastructure.md](infrastructure.md#identity-and-access).

## Where every value comes from

Nothing secret is in the repository. Values live in three places:

### GitHub (repository and environments)

| Scope        | Name                              | Kind     | Used by                                                                    | Source                                                              |
| ------------ | --------------------------------- | -------- | -------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| Repository   | `BRAND_GUARD_PATTERN`             | secret   | ci.yml (brand guard)                                                       | set by hand                                                         |
| `production` | `AWS_REGION`                      | variable | cd.yml                                                                     | [`github-environments.sh`](../scripts/infra/github-environments.sh) |
| `production` | `AWS_CD_ROLE_ARN`                 | variable | cd.yml (OIDC)                                                              | Terraform output                                                    |
| `production` | `SPA_BUCKET`                      | variable | cd.yml (S3 sync)                                                           | Terraform output                                                    |
| `production` | `CLOUDFRONT_DISTRIBUTION_ID`      | variable | cd.yml (invalidation)                                                      | Terraform output                                                    |
| `production` | `CLOUDFRONT_DOMAIN`               | variable | cd.yml (smoke test, summary)                                               | Terraform output                                                    |
| `production` | `VITE_PAYMENT_GATEWAY_URL`        | secret   | cd.yml (SPA build)                                                         | `frontend/.env.local`                                               |
| `production` | `VITE_PAYMENT_GATEWAY_PUBLIC_KEY` | secret   | cd.yml (SPA build)                                                         | `frontend/.env.local`                                               |
| `infra`      | `AWS_REGION`                      | variable | infra-power.yml                                                            | script                                                              |
| `infra`      | `AWS_POWER_ROLE_ARN`              | variable | infra-power.yml (OIDC)                                                     | Terraform output                                                    |
| `infra`      | `TF_STATE_BUCKET`                 | variable | infra-power.yml (`init`)                                                   | `infra/backend.hcl`                                                 |
| `infra`      | `CLOUDFRONT_DOMAIN`               | variable | infra-power.yml (wait for the API)                                         | Terraform output                                                    |
| `infra`      | `PAYMENT_GATEWAY_ORIGIN`          | secret   | infra-power.yml (`TF_VAR_payment_gateway_origin`, the CSP's `connect-src`) | `infra/terraform.tfvars`                                            |
| automatic    | `GITHUB_TOKEN`                    | secret   | cd.yml (push to GHCR)                                                      | GitHub                                                              |

ARNs, bucket names and the distribution id are not secrets (they grant nothing without an identity that can assume or call them), so they are variables and stay readable in logs. Anything that contains the gateway's host or keys is a secret, because the provider's name must not appear in the public repository or its logs. The public key ends up in the shipped bundle anyway (it is meant for browsers); it is a secret only to keep the host and name out of logs.

There are no AWS access keys anywhere: both environments authenticate with OIDC, and each role trusts only its own environment.

### AWS SSM Parameter Store

Runtime configuration for the API, read on the instance by the deploy script (table in [infrastructure.md](infrastructure.md#secrets-and-configuration)): the origin-verify and session secrets and the database password (generated by Terraform), the database host (compute module), the two image digests (written by the CD) and the four payment gateway values (written by `npm run infra:secrets` from `backend/.env`, never through Terraform).

### Local, gitignored files

`backend/.env`, `frontend/.env.local`, `infra/terraform.tfvars`, `infra/backend.hcl` and `.brand-guard.local`. Each has a committed `.example` (except the brand pattern) that documents the keys without values.

## Dependabot: [`dependabot.yml`](../.github/dependabot.yml)

| Ecosystem      | Directories                  | Schedule        | Grouping                                                                                          |
| -------------- | ---------------------------- | --------------- | ------------------------------------------------------------------------------------------------- |
| npm            | `/`, `/backend`, `/frontend` | weekly (Monday) | minor + patch grouped per directory; NestJS, Prisma, React and testing packages grouped by family |
| docker         | `/backend` (base image)      | weekly          | Node major ignored (must match the pinned Node 24)                                                |
| terraform      | `/infra`, `/infra/bootstrap` | monthly         | all providers in one PR                                                                           |
| github-actions | `/`                          | monthly         | all actions in one PR (SHA and comment bumped together)                                           |

Every entry has a 2-day cooldown, matching `min-release-age=2` in [`.npmrc`](../.npmrc), so the bot never proposes a version npm would refuse to install. Majors released less than six months ago are ignored for selected packages and adopted deliberately (the comments in the file record why each one is held back). Dependabot runs get no repository secrets, which the brand guard accounts for.

## Supply-chain settings ([`.npmrc`](../.npmrc))

- `min-release-age=2`: only versions published more than two days ago (most malicious releases are caught and pulled within hours).
- `allow-git=none`, `allow-remote=none`: registry packages only, no git or tarball URLs.
- `strict-allow-scripts=true`: install scripts must be listed in `package.json#allowScripts` or the install fails.
- `save-exact=true`: exact versions in every `package.json`, not only in the lockfile.

## Conventions

- **Commits**: Conventional Commits, subject at most 39 characters after `type(scope): `, body lines up to 100; English.
- **Pull requests**: [template](../.github/pull_request_template.md) with What, Why, How to test and a checklist (prepush, tests and coverage, no secrets or brand names, README/Swagger updated).
- **Formatting**: Prettier for everything ([`.prettierrc`](../.prettierrc): single quotes, no trailing commas, 100 columns), [`.editorconfig`](../.editorconfig), LF line endings enforced by [`.gitattributes`](../.gitattributes).
- **Editor**: [`.vscode/`](../.vscode) recommends the ESLint, Prettier, Jest, Prisma, Terraform, Playwright and axe extensions and formats on save.
- **AI agents**: [`AGENTS.md`](../AGENTS.md) holds the shared agent rules; [`.mcp.json`](../.mcp.json) configures the AWS MCP server with the project's AWS profile; `.claude/skills/` vendors the AWS Agent Toolkit skills relevant to this stack (Apache-2.0), marked `linguist-vendored` in [`.gitattributes`](../.gitattributes) so they do not count in the repository's language stats.

## Known gaps

- **CI has no path filters.** A docs-only PR still runs the five-browser E2E suite. Workflow-level `paths-ignore` would leave required checks pending forever; the proper fix is a "changes" job with job-level conditions, not worth the complexity here.
- **CSP changes ship with Terraform, not with the CD** (see [infrastructure.md](infrastructure.md#trade-offs)).
