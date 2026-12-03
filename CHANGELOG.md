# Changelog

All notable changes to `@varizet/node`. Versions follow [SemVer](https://semver.org/).

## [0.1.0] - 2026-12-03

- First release: `VarizetClient` for the public `/v1` API (`me`, orders, webhook endpoints,
  integrations disconnect, sandbox deposits), tolerant response schemas, retries only with the same
  `Idempotency-Key`, `VarizetApiError` / `VarizetConnectionError`, and webhook signature
  verification (`constructEvent`, secret rotation, 300 s tolerance). ESM with TypeScript types,
  Node 18+, one runtime dependency (`zod`).
