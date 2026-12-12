#!/usr/bin/env tsx
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const EXIT_OK = 0
export const EXIT_USAGE_OR_VALIDATION = 2
export const EXIT_AUTH = 3
export const EXIT_CONFLICT_OR_LIMIT = 4
export const EXIT_SERVER_OR_NETWORK = 5

const FORBIDDEN_SECRET_FLAGS = new Set([
  '--api-key',
  '--apikey',
  '--token',
  '--bearer',
  '--secret',
  '-k',
])

export interface CliRuntimeDeps {
  fetchFn?: typeof fetch
  readFileFn?: (filePath: string) => Promise<string>
  writeFileFn?: (filePath: string, data: string) => Promise<void>
  readStdinFn?: () => Promise<string>
  stdoutWrite?: (chunk: string) => void
  stderrWrite?: (chunk: string) => void
  isTTY?: boolean
}

function mapHttpStatusToExitCode(status: number): number {
  if (status === 401 || status === 403) return EXIT_AUTH
  if (status === 409 || status === 429) return EXIT_CONFLICT_OR_LIMIT
  if (status >= 400 && status < 500) return EXIT_USAGE_OR_VALIDATION
  return EXIT_SERVER_OR_NETWORK
}

async function defaultReadStdin(): Promise<string> {
  const chunks: Buffer[] = []
  for await (const chunk of process.stdin) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)))
  }
  return Buffer.concat(chunks).toString('utf8')
}

function parseFlags(argv: string[]): {
  positionals: string[]
  flags: Record<string, string | boolean>
  forbiddenFlag?: string
} {
  const positionals: string[] = []
  const flags: Record<string, string | boolean> = {}

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    const eqIdx = arg.indexOf('=')
    const flagName = eqIdx >= 0 ? arg.slice(0, eqIdx) : arg

    if (FORBIDDEN_SECRET_FLAGS.has(flagName.toLowerCase())) {
      return { positionals, flags, forbiddenFlag: flagName }
    }

    if (arg.startsWith('--')) {
      if (eqIdx >= 0) {
        flags[arg.slice(2, eqIdx)] = arg.slice(eqIdx + 1)
      } else {
        const key = arg.slice(2)
        const next = argv[i + 1]
        if (next && !next.startsWith('--') && ['format', 'out', 'idempotency-key', 'reason'].includes(key)) {
          flags[key] = next
          i++
        } else {
          flags[key] = true
        }
      }
    } else {
      positionals.push(arg)
    }
  }

  return { positionals, flags }
}

/**
 * Pure entry point for the Undreseller Catalog CLI (`npm run catalog -- <cmd>`).
 * - Pure JSON on `stdout`; diagnostics/errors strictly on `stderr`.
 * - Credentials read ONLY from `UNDRESELLER_URL` and `UNDRESELLER_API_KEY`.
 * - Non-TTY mutations require `--yes` (and `--idempotency-key` for `--apply`).
 */
export async function runCatalogCli(
  argv: string[],
  env: Record<string, string | undefined> = process.env,
  deps: CliRuntimeDeps = {},
): Promise<number> {
  const fetchFn = deps.fetchFn ?? fetch
  const readFileFn = deps.readFileFn ?? ((p) => fs.readFile(p, 'utf8'))
  const writeFileFn = deps.writeFileFn ?? ((p, d) => fs.writeFile(p, d, 'utf8'))
  const readStdinFn = deps.readStdinFn ?? defaultReadStdin
  const out = deps.stdoutWrite ?? ((s) => { process.stdout.write(s) })
  const err = deps.stderrWrite ?? ((s) => { process.stderr.write(s) })
  const isTTY = deps.isTTY ?? Boolean(process.stdout.isTTY && process.stdin.isTTY)

  const parsed = parseFlags(argv)
  if (parsed.forbiddenFlag) {
    err(
      `Security error: "${parsed.forbiddenFlag}" CLI flag is forbidden. Pass credentials via UNDRESELLER_API_KEY env var only.\n`,
    )
    return EXIT_USAGE_OR_VALIDATION
  }

  const [cmd, sub, arg3] = parsed.positionals
  if (!cmd || cmd === 'help' || parsed.flags.help) {
    out(
      JSON.stringify(
        {
          commands: [
            'doctor',
            'schema',
            'export [--format jsonl|csv] [--out <file>]',
            'import <file|-> --dry-run|--apply [--yes] [--idempotency-key <key>]',
            'rollback <batchId> [--yes] [--reason <text>]',
            'preset list',
            'preset apply <barbershop|beauty-salon> [--dry-run|--apply] [--yes] [--idempotency-key <key>]',
          ],
          env: ['UNDRESELLER_URL', 'UNDRESELLER_API_KEY'],
          exitCodes: { 0: 'ok', 2: 'usage/validation', 3: 'auth', 4: 'conflict/rate-limit', 5: 'server/network' },
        },
        null,
        2,
      ) + '\n',
    )
    return EXIT_OK
  }

  const baseUrl = (env.UNDRESELLER_URL ?? '').trim().replace(/\/+$/, '')
  const apiKey = (env.UNDRESELLER_API_KEY ?? '').trim()

  if (!baseUrl || !apiKey) {
    err('Missing required env vars: set UNDRESELLER_URL and UNDRESELLER_API_KEY.\n')
    return EXIT_USAGE_OR_VALIDATION
  }

  const authHeaders: Record<string, string> = {
    Authorization: `Bearer ${apiKey}`,
    Accept: 'application/json',
  }

  async function apiRequest(
    method: string,
    pathname: string,
    options?: { body?: string; headers?: Record<string, string> },
  ): Promise<{ ok: boolean; status: number; text: string; json: unknown }> {
    try {
      const res = await fetchFn(`${baseUrl}${pathname}`, {
        method,
        headers: { ...authHeaders, ...(options?.headers ?? {}) },
        body: options?.body,
      })
      const text = await res.text()
      let json: unknown = null
      try {
        json = text ? JSON.parse(text) : null
      } catch {
        json = null
      }
      return { ok: res.ok, status: res.status, text, json }
    } catch (e) {
      err(`Network error calling ${pathname}: ${e instanceof Error ? e.message : String(e)}\n`)
      return { ok: false, status: 503, text: '', json: null }
    }
  }

  // 1. doctor
  if (cmd === 'doctor') {
    const [schemaRes, readinessRes] = await Promise.all([
      apiRequest('GET', '/api/admin/catalog/schema'),
      apiRequest('GET', '/api/admin/catalog/readiness'),
    ])
    if (!schemaRes.ok) {
      err(`Doctor failed on /schema (HTTP ${schemaRes.status}): ${schemaRes.text}\n`)
      return mapHttpStatusToExitCode(schemaRes.status)
    }
    if (!readinessRes.ok) {
      err(`Doctor failed on /readiness (HTTP ${readinessRes.status}): ${readinessRes.text}\n`)
      return mapHttpStatusToExitCode(readinessRes.status)
    }
    out(
      JSON.stringify(
        {
          ok: true,
          url: baseUrl,
          schemaVersion: (schemaRes.json as { schemaVersion?: number } | null)?.schemaVersion ?? 1,
          readiness: readinessRes.json,
        },
        null,
        2,
      ) + '\n',
    )
    return EXIT_OK
  }

  // 2. schema
  if (cmd === 'schema') {
    const res = await apiRequest('GET', '/api/admin/catalog/schema')
    if (!res.ok) {
      err(`Schema fetch failed (HTTP ${res.status}): ${res.text}\n`)
      return mapHttpStatusToExitCode(res.status)
    }
    out(`${JSON.stringify(res.json, null, 2)}\n`)
    return EXIT_OK
  }

  // 3. export
  if (cmd === 'export') {
    const format = String(parsed.flags.format ?? 'jsonl').toLowerCase()
    if (format !== 'jsonl' && format !== 'csv') {
      err('Invalid --format value. Use "jsonl" or "csv".\n')
      return EXIT_USAGE_OR_VALIDATION
    }
    const res = await apiRequest('GET', `/api/admin/catalog/export?format=${encodeURIComponent(format)}`, {
      headers: { Accept: format === 'csv' ? 'text/csv' : 'application/x-ndjson' },
    })
    if (!res.ok) {
      err(`Export failed (HTTP ${res.status}): ${res.text}\n`)
      return mapHttpStatusToExitCode(res.status)
    }
    if (typeof parsed.flags.out === 'string' && parsed.flags.out) {
      await writeFileFn(parsed.flags.out, res.text)
      out(
        JSON.stringify({
          ok: true,
          format,
          out: parsed.flags.out,
          bytes: Buffer.byteLength(res.text, 'utf8'),
        }) + '\n',
      )
    } else {
      out(res.text)
    }
    return EXIT_OK
  }

  // 4. import <file|-> --dry-run|--apply
  if (cmd === 'import') {
    const targetFile = sub
    if (!targetFile) {
      err('Usage: catalog import <file|-> --dry-run|--apply [--yes] [--idempotency-key <key>]\n')
      return EXIT_USAGE_OR_VALIDATION
    }

    const wantApply = Boolean(parsed.flags.apply)
    const wantDryRun = Boolean(parsed.flags['dry-run']) || !wantApply
    const yesFlag = Boolean(parsed.flags.yes)
    const idempotencyKey =
      typeof parsed.flags['idempotency-key'] === 'string'
        ? parsed.flags['idempotency-key'].trim()
        : ''

    if (wantApply && !isTTY) {
      if (!yesFlag) {
        err('Non-TTY apply requires explicit --yes flag.\n')
        return EXIT_USAGE_OR_VALIDATION
      }
      if (!idempotencyKey) {
        err('Non-TTY apply requires explicit --idempotency-key <key>.\n')
        return EXIT_USAGE_OR_VALIDATION
      }
    }

    let rawContent: string
    try {
      rawContent = targetFile === '-' ? await readStdinFn() : await readFileFn(targetFile)
    } catch (e) {
      err(`Could not read input "${targetFile}": ${e instanceof Error ? e.message : String(e)}\n`)
      return EXIT_USAGE_OR_VALIDATION
    }

    const ext = targetFile === '-' ? '.jsonl' : path.extname(targetFile).toLowerCase()
    const contentType =
      ext === '.csv'
        ? 'text/csv; charset=utf-8'
        : ext === '.json'
          ? 'application/json; charset=utf-8'
          : 'application/x-ndjson; charset=utf-8'

    const planRes = await apiRequest('POST', '/api/admin/catalog/plan', {
      body: rawContent,
      headers: {
        'Content-Type': contentType,
        'X-Catalog-Source': 'cli',
      },
    })

    if (!planRes.ok) {
      err(`Dry-run plan failed (HTTP ${planRes.status}): ${planRes.text}\n`)
      return mapHttpStatusToExitCode(planRes.status)
    }

    const planReport = planRes.json as { batchId: number; errors?: unknown[]; status?: string }
    if ((planReport.errors?.length ?? 0) > 0) {
      out(`${JSON.stringify(planReport, null, 2)}\n`)
      err(`Validation failed with ${planReport.errors!.length} error(s).\n`)
      return EXIT_USAGE_OR_VALIDATION
    }

    if (wantDryRun && !wantApply) {
      out(`${JSON.stringify(planReport, null, 2)}\n`)
      return EXIT_OK
    }

    const finalKey = idempotencyKey || `cli-${planReport.batchId}-${Date.now()}`
    const applyRes = await apiRequest('POST', `/api/admin/catalog/batches/${planReport.batchId}/apply`, {
      body: JSON.stringify({ idempotencyKey: finalKey }),
      headers: {
        'Content-Type': 'application/json',
        'Idempotency-Key': finalKey,
      },
    })

    if (!applyRes.ok) {
      err(`Apply failed (HTTP ${applyRes.status}): ${applyRes.text}\n`)
      return mapHttpStatusToExitCode(applyRes.status)
    }

    out(`${JSON.stringify(applyRes.json, null, 2)}\n`)
    err(
      `Batch #${planReport.batchId} staged as drafts. Human OWNER must publish in ${baseUrl}/admin/catalog-import.\n`,
    )
    return EXIT_OK
  }

  // 5. rollback <batchId>
  if (cmd === 'rollback') {
    const batchId = Number.parseInt(sub ?? '', 10)
    if (!Number.isInteger(batchId) || batchId <= 0) {
      err('Usage: catalog rollback <batchId> [--yes] [--reason <text>]\n')
      return EXIT_USAGE_OR_VALIDATION
    }
    if (!isTTY && !parsed.flags.yes) {
      err('Non-TTY rollback requires explicit --yes flag.\n')
      return EXIT_USAGE_OR_VALIDATION
    }
    const reason = typeof parsed.flags.reason === 'string' ? parsed.flags.reason : 'CLI rollback'
    const res = await apiRequest('POST', `/api/admin/catalog/batches/${batchId}/rollback`, {
      body: JSON.stringify({ reason }),
      headers: { 'Content-Type': 'application/json' },
    })
    if (!res.ok) {
      err(`Rollback failed (HTTP ${res.status}): ${res.text}\n`)
      return mapHttpStatusToExitCode(res.status)
    }
    out(`${JSON.stringify(res.json, null, 2)}\n`)
    return EXIT_OK
  }

  // 6. preset list | apply <id>
  if (cmd === 'preset') {
    if (sub === 'list') {
      const res = await apiRequest('GET', '/api/admin/catalog/presets')
      if (!res.ok) {
        err(`Preset list failed (HTTP ${res.status}): ${res.text}\n`)
        return mapHttpStatusToExitCode(res.status)
      }
      out(`${JSON.stringify(res.json, null, 2)}\n`)
      return EXIT_OK
    }
    if (sub === 'apply' && arg3) {
      const wantApply = Boolean(parsed.flags.apply)
      const yesFlag = Boolean(parsed.flags.yes)
      const idempotencyKey =
        typeof parsed.flags['idempotency-key'] === 'string'
          ? parsed.flags['idempotency-key'].trim()
          : ''

      if (wantApply && !isTTY && (!yesFlag || !idempotencyKey)) {
        err('Non-TTY preset --apply requires both --yes and --idempotency-key <key>.\n')
        return EXIT_USAGE_OR_VALIDATION
      }

      const res = await apiRequest('POST', '/api/admin/catalog/presets', {
        body: JSON.stringify({
          presetId: arg3,
          mode: wantApply ? 'apply' : 'plan',
          ...(idempotencyKey ? { idempotencyKey } : {}),
        }),
        headers: { 'Content-Type': 'application/json' },
      })
      if (!res.ok) {
        err(`Preset apply failed (HTTP ${res.status}): ${res.text}\n`)
        return mapHttpStatusToExitCode(res.status)
      }
      out(`${JSON.stringify(res.json, null, 2)}\n`)
      return EXIT_OK
    }
    err('Usage: catalog preset list | catalog preset apply <id> [--dry-run|--apply] [--yes] [--idempotency-key <key>]\n')
    return EXIT_USAGE_OR_VALIDATION
  }

  err(`Unknown command "${cmd}". Run with --help for usage.\n`)
  return EXIT_USAGE_OR_VALIDATION
}

const isDirectExecution =
  typeof process !== 'undefined' &&
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))

if (isDirectExecution) {
  runCatalogCli(process.argv.slice(2))
    .then((code) => {
      process.exitCode = code
    })
    .catch((e) => {
      process.stderr.write(`Fatal CLI error: ${e instanceof Error ? e.message : String(e)}\n`)
      process.exitCode = EXIT_SERVER_OR_NETWORK
    })
}
