# 017 Setup Evidence

Date: 2026-11-30  
Branch: `017-code-review`  
Baseline: `814a55b06830dfd77c227bdb84da95db3392577`  
Implementation HEAD at capture: `dd63ae8` plus the current working tree.

## Supply chain

- Runtime dependency diff versus baseline: **0**.
- `pnpm audit --audit-level=high`: exit 0; **0 high/critical**, 13 moderate advisories.
- `pnpm --version`: `12.23.0`; `packageManager`: `pnpm@12.23.0`.
- Declared Vitest: `4.0.18`; effective lockfile/workspace override: `4.1.0`.
- `allowBuilds` is explicit for the existing native/build packages.

## Quality gates

- `pnpm validate`: PASS (`tsc --noEmit`).
- `pnpm lint`: PASS with 0 errors and 277 warnings at the final checkpoint.
- `pnpm test:int`: PASS — 26 files, 271 tests at the final checkpoint.
- `.githooks/pre-push`: PASS — Postgres guard, validate, lint, full integration suite; final line `pre-push: all gates green`. The retained first-run log is the earlier 24-file/259-test checkpoint.
- Hook index mode: `100755`; `core.hooksPath=.githooks`.

Full pre-push output: [`setup-pre-push.log`](./setup-pre-push.log).

## Open setup item

T001 remains partial: the package entries for `rotate:telegram-outbox-key` and `ops:sign-devops-proof` are intentionally deferred until their T022/T050 script implementations exist, so the commands are not left pointing at missing files.
