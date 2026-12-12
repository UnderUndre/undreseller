import fs from 'node:fs/promises'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

import {
  EXIT_AUTH,
  EXIT_CONFLICT_OR_LIMIT,
  EXIT_OK,
  EXIT_SERVER_OR_NETWORK,
  EXIT_USAGE_OR_VALIDATION,
  runCatalogCli,
} from '@/cli/catalog'

function makeMockFetch(
  handlers: Record<string, { status: number; body: unknown }>,
): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const urlStr = typeof input === 'string' ? input : input.toString()
    const u = new URL(urlStr)
    const key = `${(init?.method ?? 'GET').toUpperCase()} ${u.pathname}${u.search}`
    const hit = handlers[key] ?? handlers[`${(init?.method ?? 'GET').toUpperCase()} ${u.pathname}`]
    if (!hit) {
      return new Response(JSON.stringify({ error: 'NOT_MOCKED', key }), { status: 404 })
    }
    const text = typeof hit.body === 'string' ? hit.body : JSON.stringify(hit.body)
    return new Response(text, { status: hit.status })
  }) as typeof fetch
}

describe('019 Agent CLI & SKILL.md compliance', () => {
  const baseEnv = {
    UNDRESELLER_URL: 'https://shop.example.test',
    UNDRESELLER_API_KEY: 'test-owner-api-key',
  }

  it('rejects --api-key and --token CLI flags with exit code 2 (env-only credentials)', async () => {
    let stderr = ''
    let stdout = ''
    const code1 = await runCatalogCli(['doctor', '--api-key=secret'], baseEnv, {
      stdoutWrite: (s) => { stdout += s },
      stderrWrite: (s) => { stderr += s },
    })
    expect(code1).toBe(EXIT_USAGE_OR_VALIDATION)
    expect(stdout).toBe('')
    expect(stderr).toContain('UNDRESELLER_API_KEY')

    stderr = ''
    const code2 = await runCatalogCli(['doctor', '--token', 'secret'], baseEnv, {
      stderrWrite: (s) => { stderr += s },
    })
    expect(code2).toBe(EXIT_USAGE_OR_VALIDATION)
    expect(stderr).toContain('forbidden')
  })

  it('requires --yes and --idempotency-key for non-TTY --apply and --yes for non-TTY rollback', async () => {
    let stderr = ''
    const noYes = await runCatalogCli(['import', 'plan.jsonl', '--apply'], baseEnv, {
      isTTY: false,
      stderrWrite: (s) => { stderr += s },
    })
    expect(noYes).toBe(EXIT_USAGE_OR_VALIDATION)
    expect(stderr).toContain('--yes')

    stderr = ''
    const noKey = await runCatalogCli(['import', 'plan.jsonl', '--apply', '--yes'], baseEnv, {
      isTTY: false,
      stderrWrite: (s) => { stderr += s },
    })
    expect(noKey).toBe(EXIT_USAGE_OR_VALIDATION)
    expect(stderr).toContain('--idempotency-key')

    stderr = ''
    const noRollbackYes = await runCatalogCli(['rollback', '12'], baseEnv, {
      isTTY: false,
      stderrWrite: (s) => { stderr += s },
    })
    expect(noRollbackYes).toBe(EXIT_USAGE_OR_VALIDATION)
    expect(stderr).toContain('--yes')
  })

  it('emits pure JSON on stdout for doctor and maps HTTP statuses to exit codes 3/4/5', async () => {
    let stdout = ''
    let stderr = ''
    const codeOk = await runCatalogCli(['doctor'], baseEnv, {
      fetchFn: makeMockFetch({
        'GET /api/admin/catalog/schema': { status: 200, body: { schemaVersion: 1 } },
        'GET /api/admin/catalog/readiness': { status: 200, body: { ready: true, checks: [] } },
      }),
      stdoutWrite: (s) => { stdout += s },
      stderrWrite: (s) => { stderr += s },
    })
    expect(codeOk).toBe(EXIT_OK)
    expect(stderr).toBe('')
    expect(JSON.parse(stdout)).toMatchObject({ ok: true, schemaVersion: 1 })

    const code403 = await runCatalogCli(['schema'], baseEnv, {
      fetchFn: makeMockFetch({
        'GET /api/admin/catalog/schema': { status: 403, body: { error: 'FORBIDDEN' } },
      }),
      stderrWrite: () => {},
    })
    expect(code403).toBe(EXIT_AUTH)

    const code409 = await runCatalogCli(
      ['import', 'plan.jsonl', '--apply', '--yes', '--idempotency-key', 'k1'],
      baseEnv,
      {
        isTTY: false,
        readFileFn: async () => JSON.stringify({ schemaVersion: 1, entities: { categories: [{ title: 'A' }] } }),
        fetchFn: makeMockFetch({
          'POST /api/admin/catalog/plan': { status: 200, body: { batchId: 5, errors: [], status: 'planned' } },
          'POST /api/admin/catalog/batches/5/apply': { status: 409, body: { error: 'IMPORT_IN_PROGRESS' } },
        }),
        stderrWrite: () => {},
      },
    )
    expect(code409).toBe(EXIT_CONFLICT_OR_LIMIT)

    const code500 = await runCatalogCli(['schema'], baseEnv, {
      fetchFn: makeMockFetch({
        'GET /api/admin/catalog/schema': { status: 500, body: { error: 'INTERNAL_ERROR' } },
      }),
      stderrWrite: () => {},
    })
    expect(code500).toBe(EXIT_SERVER_OR_NETWORK)
  })

  it('runs dry-run and apply with pure JSON stdout and human publish reminder on stderr', async () => {
    let stdout = ''
    let stderr = ''
    const code = await runCatalogCli(
      ['import', 'catalog.jsonl', '--apply', '--yes', '--idempotency-key', 'k-apply-1'],
      baseEnv,
      {
        isTTY: false,
        readFileFn: async () => '{"entity":"categories","title":"Haircuts"}\n',
        fetchFn: makeMockFetch({
          'POST /api/admin/catalog/plan': { status: 200, body: { batchId: 42, errors: [], status: 'planned' } },
          'POST /api/admin/catalog/batches/42/apply': {
            status: 200,
            body: { batchId: 42, status: 'applied', createdCount: 1 },
          },
        }),
        stdoutWrite: (s) => { stdout += s },
        stderrWrite: (s) => { stderr += s },
      },
    )
    expect(code).toBe(EXIT_OK)
    expect(JSON.parse(stdout)).toMatchObject({ batchId: 42, status: 'applied' })
    expect(stderr).toContain('/admin/catalog-import')
  })

  it('keeps .claude/skills/undreseller-catalog/SKILL.md within <= 900 token budget', async () => {
    const skillPath = path.resolve(process.cwd(), '.claude/skills/undreseller-catalog/SKILL.md')
    const content = await fs.readFile(skillPath, 'utf8')
    // Conservative token approximation: words * 1.35 and chars / 3.5
    const wordTokens = Math.ceil(content.split(/\s+/).filter(Boolean).length * 1.35)
    const charTokens = Math.ceil(content.length / 3.5)
    expect(Math.max(wordTokens, charTokens)).toBeLessThanOrEqual(900)
    expect(content).toContain('UNDRESELLER_API_KEY')
    expect(content).toContain('--dry-run')
    expect(content).toContain('--idempotency-key')
  })
})
