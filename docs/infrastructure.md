# Infrastructure

Everything in AWS is described with Terraform in [`infra/`](../infra). This document explains what is deployed, why each piece exists, how a deploy reaches the instance, how the demo is switched on and off, and how to rebuild it from an empty account. The workflows that drive it are in [cicd.md](cicd.md); the security reasoning is summarized in [security.md](security.md).

## Goals and constraints

- **Inside the AWS free credits.** The account is on the Free plan (credits, no invoice). That rules out the usual production building blocks that bill by the hour even when idle: NAT gateway, Application Load Balancer, ElastiCache, WAF, Secrets Manager, Route 53 hosted zone.
- **HTTPS for the browser, one origin for SPA and API.** CloudFront gives free TLS on `*.cloudfront.net` and lets the SPA and `/api/*` share one origin, so there is no CORS to configure or attack.
- **No long-lived credentials anywhere.** GitHub Actions use OIDC roles, the instance uses an instance profile, operators use SSO/MFA profiles, and there is no SSH.
- **Reproducible and cheap at rest.** A single variable switches off everything billed by the hour; what stays costs about USD 0.

## Topology

```mermaid
flowchart LR
  browser["Browser"]
  subgraph edge["CloudFront (global)"]
    rewrite["Function: SPA rewrite"]
    offline["Function: 503 DEMO_OFFLINE<br/>(only while compute is off)"]
  end
  subgraph region["us-east-1, default VPC"]
    s3[("S3 SPA bucket<br/>private, OAC")]
    subgraph compute["Compute layer (compute_enabled)"]
      ec2["EC2 t3.micro, AL2023<br/>Docker: api container"]
      rds[("RDS PostgreSQL 18<br/>db.t4g.micro, not public")]
    end
    ssm["SSM Parameter Store<br/>secrets, image digests, db host"]
    logs["CloudWatch Logs<br/>7 days"]
  end
  ghcr["GHCR<br/>api + migrator images"]
  gw["Payment gateway sandbox"]

  browser -- "HTTPS (h2/h3)" --> edge
  edge -- "default behavior, SigV4 (OAC)" --> s3
  edge -- "/api/*, HTTP :80 + X-Origin-Verify" --> ec2
  ec2 -- "TLS verify-full :5432" --> rds
  ec2 -- "reads at boot and deploy" --> ssm
  ec2 -- "awslogs" --> logs
  ec2 -- "pull by digest" --> ghcr
  ec2 -- "HTTPS :443" --> gw
```

## Two layers and the power switch

Terraform manages two layers in one state. The root module ([`main.tf`](../infra/main.tf), [`cdn.tf`](../infra/cdn.tf), [`github.tf`](../infra/github.tf)) is the **fixed layer**; the [`modules/compute`](../infra/modules/compute) module is the **compute layer**, instantiated with `count = var.compute_enabled ? 1 : 0`.

| Layer   | Resources                                                                                                                                                                                                                                                                                 | Cost at rest                                                             | Survives power-off          |
| ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ | --------------------------- |
| Fixed   | S3 SPA bucket and policy, CloudFront distribution, 2 CloudFront Functions, 2 response headers policies, OAC, GitHub OIDC provider and 2 roles, instance role and profile, SSM parameters (secrets, image digests), 2 log groups, SSM deploy document, DB subnet group and parameter group | about USD 0 (requests and storage only)                                  | yes                         |
| Compute | EC2 instance, RDS instance, 2 security groups and their 4 rules, SSM `database/host` parameter                                                                                                                                                                                            | about USD 0.9 per day (t3.micro, db.t4g.micro, public IPv4, gp3 storage) | no, destroyed with its data |

Design details that make the switch safe:

- **`compute_enabled` has no default** ([`variables.tf`](../infra/variables.tf)). Every `apply` must say `true` or `false`, so nobody turns the demo off (or on) by omission.
- **The URL never changes.** CloudFront is in the fixed layer. While compute is on, the `/api/*` behavior targets the instance's public DNS name through a `dynamic "origin"` block. While it is off, the same behavior targets the S3 origin and a viewer-request CloudFront Function ([`demo-offline.js`](../infra/functions/demo-offline.js)) answers before any origin is contacted: `503`, `application/problem+json`, `code: DEMO_OFFLINE`, `Retry-After: 3600`, `Cache-Control: no-store`. The SPA recognizes that code and shows "La demo está apagada" instead of a generic error.
- **Data does not survive a power-off, on purpose.** RDS has `backup_retention_period = 0` and `skip_final_snapshot = true`, so destroy is fast and leaves nothing billable (no snapshots, volumes or Elastic IPs). The migrator re-creates the schema and the idempotent seed restores the catalog on the next power-on.
- **Image digests outlive the instance.** The CD writes the last built images to SSM (`/kiosko-checkout/images/{api,migrator}`) even while the demo is off; on power-on, cloud-init deploys exactly those images, so no CD run is needed.
- **Settings that cost nothing live in the fixed layer** (DB subnet group, parameter group, log groups, IAM, deploy document), so the compute module only contains what is billed by the hour and a power cycle touches as few resources as possible (9 resources plus the distribution update, as observed in the power-off test).

How to switch: Actions, **Infra power**, `on` or `off` (owner approval required), or locally `npm run infra:up`, `npm run infra:down`, `npm run infra:status` (root [`package.json`](../package.json); they default to the `kiosko-checkout` AWS profile). Power-on takes about 10 to 15 minutes: RDS creation dominates, then the instance boots and deploys.

## Edge: CloudFront and S3

| Setting             | Value                                                                                                                | Why                                                                               |
| ------------------- | -------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| Origins             | `spa` (S3 regional domain, OAC SigV4 always) and `api` (instance public DNS, HTTP :80)                               | Same origin for SPA and API: no CORS                                              |
| Default behavior    | S3, `Managed-CachingOptimized`, GET/HEAD/OPTIONS, compression, `redirect-to-https`, SPA rewrite function             | Static assets cached at the edge                                                  |
| `/api/*` behavior   | `Managed-CachingDisabled`, `Managed-AllViewerExceptHostHeader`, all methods, `redirect-to-https`, API headers policy | Never cache API answers; forward cookies, query strings and headers except `Host` |
| Origin read timeout | 30 s                                                                                                                 | Upper bound that the backend's outbound time budgets stay under                   |
| Protocols           | `http2and3`, IPv6 on, `PriceClass_100`                                                                               | Modern transport, cheapest price class                                            |
| Certificate         | Default `*.cloudfront.net`                                                                                           | No custom domain (see trade-offs)                                                 |

**SPA rewrite** ([`spa-rewrite.js`](../infra/functions/spa-rewrite.js)): a viewer-request function on the default behavior rewrites any path whose last segment has no dot to `/index.html`. It replaces the common "custom error response 403/404 → index.html" trick, which would also turn real API errors into the SPA shell; the function only runs on the S3 behavior, so `/api/*` errors keep their status and body.

**Response headers policies** ([`cdn.tf`](../infra/cdn.tf)):

- `spa`: CSP built at plan time from [`frontend/security-headers.json`](../frontend/security-headers.json) (the same file the Playwright preview server uses, so E2E runs under the production CSP; the `PAYMENT_GATEWAY_ORIGIN` placeholder is replaced by the sensitive variable), `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, HSTS one year with `includeSubDomains` and without `preload`, `Permissions-Policy` from the same JSON, `Cross-Origin-Opener-Policy: same-origin`, and the origin's `Server` header removed.
- `api`: only transport-level headers (`nosniff`, HSTS) because the API sets its own CSP and security headers with helmet.

**SPA bucket**: private (all four Block Public Access flags), `BucketOwnerEnforced` (ACLs disabled), SSE-S3, a bucket policy that only lets this distribution read (`AWS:SourceArn` condition) and denies any non-TLS access. `force_destroy = true` because its content is a build artifact.

**Caching of the SPA** is decided by the CD upload: hashed files under `assets/` get `max-age=31536000, immutable`, `index.html` gets `no-cache` (always revalidated, so a deploy is visible immediately), other public files one hour. Old hashed assets are kept so tabs opened before a deploy keep working.

## Compute: EC2 and Docker

- **Instance**: t3.micro, latest Amazon Linux 2023 AMI resolved from the public SSM parameter at creation (then `ignore_changes = [ami]`, so a newer AMI never replaces a running demo), gp3 20 GB encrypted root volume, public IPv4 (the default VPC has no NAT, so it is the only way out), tags `Role=api` and `Project`.
- **No SSH**: no key pair and no port 22. Operators use Session Manager; the instance role has `AmazonSSMManagedInstanceCore`.
- **IMDSv2 required, hop limit 1**: the metadata service rejects token-less requests (verified: 401) and a container, one network hop further, cannot reach the instance credentials.
- **First boot** ([`user-data.sh.tftpl`](../infra/modules/compute/user-data.sh.tftpl)): installs Docker, adds 1 GB of swap (the t3.micro has 1 GB RAM), downloads the regional RDS CA bundle to `/etc/ssl/rds/ca.pem`, writes the deploy script to `/opt/kiosko/deploy.sh` (mode 700) and runs it. `user_data_replace_on_change` means a change to either script creates a fresh instance on the next apply instead of drifting.

### The deploy script

[`deploy.sh.tftpl`](../infra/modules/compute/deploy.sh.tftpl) is the only thing that ever starts containers, both on first boot and from the CD:

1. Takes a host-wide `flock`, so cloud-init and a CD run can never deploy at the same time.
2. Reads the image references from SSM; if they are still `none` (fresh account, CD never ran) it exits successfully.
3. Reads secrets from SSM on the host and writes env files into `mktemp -d /run/kiosko-deploy.XXXXXX` (tmpfs, `umask 077`), removed by an `EXIT` trap. Secrets never appear in `docker inspect` command lines or in Terraform state (the gateway keys) and never touch the EBS disk.
4. Runs the `migrator` container to completion: `prisma migrate deploy`, then the idempotent seed. The Prisma CLI ignores `sslrootcert` and does not verify the hostname, so it gets its own URL (`MIGRATE_DATABASE_URL`, `sslmode=require&sslcert=<CA>&sslaccept=strict`); the API and the seed use `pg` with `sslmode=verify-full&sslrootcert=<CA>`.
5. Replaces the `api` container (`--restart unless-stopped`, port 80 → 3000) and polls `/api/health/ready` (with the origin header) for up to 90 s. If it never becomes healthy, it starts the previous image again and exits 1, which fails the CD.
6. Keeps the two most recent images per repository (current and rollback) and prunes the rest.

Both containers run with the same hardening: `--read-only` root filesystem, a 64 MB `noexec,nosuid` tmpfs on `/tmp`, `--cap-drop ALL`, `no-new-privileges`, `--pids-limit 256`, `--memory 512m`, the CA bundle mounted read-only, and the `awslogs` driver to `/kiosko-checkout/api` (7 days). The API process gets `--max-old-space-size=384` to stay inside the container limit.

The deployment raises the per-session and per-email payment limits to 20 (defaults are 5) so evaluators can repeat the flow; see [backend.md](backend.md) for the rate-limit design.

## Database: RDS PostgreSQL

- PostgreSQL 18 (same major as `docker-compose.yml` locally), db.t4g.micro, gp3 20 GB, encrypted, single AZ (same AZ as the instance: no cross-AZ traffic), `publicly_accessible = false`.
- The DB subnet group spans three subnets of the default VPC because RDS requires at least two AZs even for a single-AZ instance. These are the default VPC's subnets; what keeps the database private is `publicly_accessible = false` (no public address) plus a security group that only admits the API's security group on 5432.
- Parameter group `postgres18`: `rds.force_ssl = 1` (static parameter, so `apply_method = "pending-reboot"`; a new instance starts with it) and `log_min_duration_statement = 500` ms, exported to CloudWatch through a pre-created log group with 7-day retention (otherwise RDS creates it with "never expire").
- Credentials: random 32-character password generated by Terraform (`random_password`), stored as SecureString, read by the deploy script.

## Network rules

| Rule        | Source / destination                                    | Port |
| ----------- | ------------------------------------------------------- | ---- |
| API ingress | CloudFront origin-facing managed prefix list only       | 80   |
| API egress  | anywhere (GHCR, payment gateway, AWS APIs, OS packages) | 443  |
| API egress  | DB security group                                       | 5432 |
| DB ingress  | API security group                                      | 5432 |

Direct requests to the instance's public DNS time out (verified in QA); a request that reaches it some other way still fails the `X-Origin-Verify` check in the API (403).

## Secrets and configuration

All runtime configuration lives in SSM Parameter Store under `/kiosko-checkout/` (standard tier: free; SecureString encrypted with the AWS-managed `aws/ssm` key).

| Parameter                                                                   | Type         | Written by                                                                                           | Read by                                                                           |
| --------------------------------------------------------------------------- | ------------ | ---------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| `secrets/origin-verify`                                                     | SecureString | Terraform (`random_password`, 48 chars)                                                              | deploy script (API env); also set as the CloudFront custom origin header          |
| `secrets/session`                                                           | SecureString | Terraform (`random_password`, 48 chars)                                                              | deploy script (API `SESSION_SECRET`, HMAC of session cookies and rate-limit keys) |
| `database/password`                                                         | SecureString | Terraform (`random_password`, 32 chars)                                                              | deploy script                                                                     |
| `database/host`                                                             | String       | Terraform, compute module (exists only while on)                                                     | deploy script                                                                     |
| `images/api`, `images/migrator`                                             | String       | CD (`ignore_changes = [value]` in Terraform, initial value `none`)                                   | deploy script                                                                     |
| `payment-gateway/base-url`, `public-key`, `private-key`, `integrity-secret` | SecureString | [`put-gateway-secrets.sh`](../scripts/infra/put-gateway-secrets.sh) from `backend/.env`, out of band | deploy script                                                                     |

The gateway keys are deliberately **not** Terraform resources: anything Terraform manages ends up in plain text in the state file. The generated secrets do live in the state, which is why the state bucket is private, encrypted, versioned and TLS-only.

## Identity and access

| Principal                      | Trust                                                          | Can do                                                                                                                                                                                                                                             |
| ------------------------------ | -------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `kiosko-checkout-api-instance` | EC2, `aws:SourceAccount` condition                             | SSM core (Session Manager, Run Command), `GetParameter(s)` on `/kiosko-checkout/*`, write to its log group                                                                                                                                         |
| `kiosko-checkout-github-cd`    | GitHub OIDC, environment `production` of this repo             | Sync the SPA bucket, invalidate this distribution, write the two image parameters, run the deploy document only, only on instances tagged `Project=kiosko-checkout` and `Role=api`, read command results                                           |
| `kiosko-checkout-github-power` | GitHub OIDC, environment `infra` of this repo (owner approval) | `ReadOnlyAccess` (Terraform refresh) with an explicit deny on the gateway keys, read/write of the state object and its lock, create/delete of exactly the compute resources, `PassRole` of the instance role to EC2 only, update this distribution |

The OIDC trust policy pins `aud = sts.amazonaws.com` and the `sub` claim to `repo:<owner>/<repo>:environment:<env>`. GitHub now issues immutable subjects (`repo:<owner>@<id>/<repo>@<id>:environment:<env>`) that survive renames; the trust policy accepts both forms (the first CD run failed with `AccessDenied` until the immutable form was added). Because the trust is per environment, a workflow on a feature branch cannot assume either role: both environments only allow `main`.

The CD role cannot run arbitrary shell: `ssm:SendCommand` is allowed on one document (`kiosko-checkout-deploy`, which only runs `/opt/kiosko/deploy.sh`) and on instances with the right tags; both resources are required for the call to succeed.

## Terraform state

- Bootstrap ([`infra/bootstrap`](../infra/bootstrap)) creates the state bucket with local state, once: versioning, Block Public Access, `BucketOwnerEnforced`, SSE, a 30-day lifecycle for noncurrent versions, a TLS-only policy and `prevent_destroy`.
- The main configuration uses the S3 backend with S3-native locking (`use_lockfile = true`, no DynamoDB table) and a partial configuration: the bucket name comes from `infra/backend.hcl` locally (gitignored, from [`backend.hcl.example`](../infra/backend.hcl.example)) or from the `TF_STATE_BUCKET` variable in Actions.
- Providers are pinned exactly (`aws 6.75.0`, `random 3.9.1`, Terraform `>= 1.10`, CI and Actions use 1.17.3) and the lock files carry hashes for `linux_amd64` (Actions) and `darwin_arm64` (local).
- `default_tags` stamp `Project` and `ManagedBy = terraform` on everything, which the CD uses to find the instance and the IAM conditions use to scope `SendCommand`.

## From scratch

Requirements: Terraform ≥ 1.10, the AWS CLI with a profile (`kiosko-checkout` by default) and the GitHub CLI.

```bash
terraform -chdir=infra/bootstrap init && terraform -chdir=infra/bootstrap apply   # state bucket (local state)
cp infra/backend.hcl.example infra/backend.hcl             # bucket name from the bootstrap output
cp infra/terraform.tfvars.example infra/terraform.tfvars   # gateway origin for the CSP
npm run infra:secrets        # gateway keys from backend/.env -> SSM (never in the Terraform state)
npm run infra:init
npm run infra:down           # fixed layer only (or infra:up for everything)
sh scripts/infra/github-environments.sh   # GitHub environments, variables and secrets
```

Then push to `main` or run the CD workflow to publish the images and the SPA. The GHCR packages must be public (the instance pulls without credentials) and the repository needs write access to them in the packages' Actions settings.

Useful day-to-day commands: `terraform -chdir=infra plan -var compute_enabled=false` (should report no changes while off), `terraform -chdir=infra output`, and `aws ssm start-session --target <instance-id>` for a shell on the instance.

## Cost

On-demand us-east-1 prices, rounded; everything is paid with the account's free credits.

| Item                                                         | While on      | While off |
| ------------------------------------------------------------ | ------------- | --------- |
| EC2 t3.micro + 20 GB gp3 + public IPv4                       | ~USD 0.4/day  | 0         |
| RDS db.t4g.micro + 20 GB gp3                                 | ~USD 0.45/day | 0         |
| CloudFront, S3, SSM standard, CloudWatch (7 days), Functions | cents         | cents     |

Account-level USD budgets with email alerts were created outside Terraform, so a `terraform destroy` can never remove the cost guardrail.

## Trade-offs

- **CloudFront to EC2 over HTTP.** TLS on that leg needs a certificate for a domain we own plus a load balancer or a certificate on the instance. Mitigated by: card data never reaches the backend, the security group admits only CloudFront, and every request must carry the origin secret. A real deployment adds a custom domain with ACM.
- **Default CloudFront certificate.** Its security policy has a TLSv1 minimum (browsers negotiate TLS 1.3); a custom domain would allow `TLSv1.2_2021`. HSTS is sent without `preload` because `cloudfront.net` is not ours to submit.
- **Single instance, single AZ, no backups.** Cheapest and fastest to power-cycle; a deploy has a few seconds of downtime while the container is replaced. Production would use an ASG or ECS behind an ALB, Multi-AZ RDS and backups.
- **Default VPC.** No custom VPC or private subnets with NAT (NAT alone would cost more than the whole demo). The database is still not publicly accessible.
- **CSP changes need a Terraform apply.** The SPA's CSP is part of the CloudFront headers policy, not the bundle, so editing `security-headers.json` reaches production on the next apply (local or power switch), not with the CD.
- **No WAF.** Rate limiting is in the application; a WAF rate-based rule would survive restarts and scale-out at extra cost.
