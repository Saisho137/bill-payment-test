# Documentation

Deep documentation of the Kiosko checkout. The [root README](../README.md) is the summary; these pages explain every part of the solution and the reasons behind it.

Suggested reading order:

| Document                               | What it covers                                                                                                         |
| -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| [requirements.md](requirements.md)     | Every requirement of the brief and the rubric, how it is met and where to check it                                     |
| [architecture.md](architecture.md)     | System context, runtime view, a request end to end, code organization in both apps, quality attributes                 |
| [payment-flow.md](payment-flow.md)     | The core flow: idempotency, stock reservation, the charge, polling, the reconciler, failure modes                      |
| [backend.md](backend.md)               | NestJS API: hexagonal layers, ports and adapters, ROP, API contract, data model, cross-cutting concerns, Docker images |
| [frontend.md](frontend.md)             | React SPA: layers, Redux and RTK Query, the five steps, refresh recovery, card tokenization, CSS and accessibility     |
| [security.md](security.md)             | Threat model, card data, OWASP Top 10 mapping, headers, abuse protection, known limitations                            |
| [testing.md](testing.md)               | Test strategy, tooling, coverage, what the important tests prove, Playwright E2E                                       |
| [infrastructure.md](infrastructure.md) | AWS with Terraform: layers and power switch, CloudFront, EC2, RDS, secrets, IAM, state, cost                           |
| [cicd.md](cicd.md)                     | Hooks, CI checks, branch protection, CD pipeline, power workflow, every variable and secret, Dependabot                |
| [decisions.md](decisions.md)           | Decision log: context, choice, alternatives and consequences                                                           |
| [qa-evidence.md](qa-evidence.md)       | Live QA on AWS with screenshots, defects found and fixed                                                               |
