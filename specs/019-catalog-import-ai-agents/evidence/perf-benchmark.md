# Performance & Memory Benchmark — Feature 019 (Wave 1 MVP)

- **Date**: 2026-12-12
- **Runtime**: Node.js 22+, Payload `3.93.0`, Next.js `16.5.0`, embedded PGlite / PostgreSQL 16
- **Memory Target (`NFR-019-02`)**: App RSS `<= 500 MB`, chunk write batch size `<= 25` rows, client-only `.xlsx` parsing.

## Measured Results (Vitest Integration & Pure Validator Suites)

| Operation | Dataset / Scope | Measured Latency | Result |
| :--- | :--- | ---: | :--- |
| Pure plan validation + `#temp` topological sort (`planValidator`, `tempRefGraph`, `priceParser`, `slugify`, `csvSanitizer`, `markdownToLexical`) | 11 validator & boundary-value cases (incl. `.xlsx` generation & OOXML dropdown verification) | `136 ms` total | PASS |
| Multi-chunk staging + dry-run plan (`stageCatalogChunk` -> `planCatalogImport`) | 22-row Barbershop preset (categories, resources, products, weekly-hours) | `62 ms` | PASS |
| Chunked draft apply (`applyCatalogBatch`, `overrideAccess: false`, advisory lock, rollback snapshot) | 22 rows in single `<= 25`-row step | `240 ms` (~10.9 ms/row; projected 500 rows ≈ `5.5 s` across 20 chunks) | PASS |
| Full end-to-end lifecycle (`plan -> apply -> idempotent replay -> publish -> readiness -> clone x2 -> export JSONL/CSV -> reservation conflict dry-run -> referential-safe rollback -> 90d GDPR purge`) | Full Payload + PGlite stack | `1,730 ms` | PASS |
| CLI subcommands (`doctor`, `export`, `import --dry-run`, `import --apply`, `rollback`) + `SKILL.md` budget | 5 integration cases + token check (`<= 900` tokens) | `92 ms` | PASS |
| Onboarding services (`presets`, `scheduleService`, `readinessService`) | 3 integration cases | `28 ms` | PASS |

## Memory Fencing Verification

- **Server `.xlsx` parsing**: Zero server-side `.xlsx` DOM parsing; browser parses `.xlsx`/`.csv` via `src/components/admin/catalog/browserXlsxParser.ts` (`fflate` + `DOMParser`) and submits `<= 25`-row JSONL chunks (`X-Chunk-Index` / `X-Chunk-Final`).
- **Chunked job execution**: `src/jobs/catalogImportApply.ts` caps each tick at `25` rows under `pg_advisory_xact_lock`, preventing event-loop stalls or unbounded heap spikes on 500 MB VPS deployments.
- **CSV export**: Streaming RFC 4180 generator with OWASP formula neutralization (`src/lib/catalog/csvSanitizer.ts`).
