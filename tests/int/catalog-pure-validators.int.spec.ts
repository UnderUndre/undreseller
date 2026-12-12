import { strFromU8, unzipSync } from 'fflate'
import { readSheet } from 'read-excel-file/node'
import { describe, expect, it } from 'vitest'

import { encodeCsvField, parseCsvRecords, sanitizeCsvCell, serializeCsv } from '@/lib/catalog/csvSanitizer'
import { lexicalToPlainMarkdown, markdownToLexical, stripUnsafeHtml } from '@/lib/catalog/markdownToLexical'
import { validateCatalogImportPlan } from '@/lib/catalog/planValidator'
import { parsePriceToUsdCents } from '@/lib/catalog/priceParser'
import { isValidCatalogSlug, slugifyCatalogTitle } from '@/lib/catalog/slugify'
import { validateTempRefGraph } from '@/lib/catalog/tempRefGraph'
import { generateCatalogTemplateXlsx } from '@/lib/catalog/xlsxTemplate'

describe('019 Pure Parsers, Validators & Template Generator', () => {
  describe('priceParser (USD-only, major_usd / minor_cents)', () => {
    it('normalizes valid USD formats into integer cents', () => {
      expect(parsePriceToUsdCents('$45.00', 'major_usd')).toEqual({ ok: true, cents: 4500 })
      expect(parsePriceToUsdCents('45,50', 'major_usd')).toEqual({ ok: true, cents: 4550 })
      expect(parsePriceToUsdCents('45 USD', 'major_usd')).toEqual({ ok: true, cents: 4500 })
      expect(parsePriceToUsdCents('1 200.50', 'major_usd')).toEqual({ ok: true, cents: 120050 })
      expect(parsePriceToUsdCents('1,200.50', 'major_usd')).toEqual({ ok: true, cents: 120050 })
      expect(parsePriceToUsdCents(4500, 'minor_cents')).toEqual({ ok: true, cents: 4500 })
      expect(parsePriceToUsdCents('4500', 'minor_cents')).toEqual({ ok: true, cents: 4500 })
      expect(parsePriceToUsdCents(0, 'minor_cents')).toEqual({ ok: true, cents: 0 })
    })

    it('fails closed with UNSUPPORTED_CURRENCY on non-USD symbols and ISO codes', () => {
      for (const sample of ['4500 RUB', '€40', '40 EUR', '150 AED', '£30', '30 GBP', '3500 ₽', '100 CHF']) {
        const res = parsePriceToUsdCents(sample, 'major_usd')
        expect(res.ok, `expected rejection for "${sample}"`).toBe(false)
        if (!res.ok) expect(res.code).toBe('UNSUPPORTED_CURRENCY')
      }
    })

    it('rejects negative and fractional minor_cents prices', () => {
      expect(parsePriceToUsdCents(-100, 'minor_cents').ok).toBe(false)
      expect(parsePriceToUsdCents(45.5, 'minor_cents').ok).toBe(false)
      expect(parsePriceToUsdCents('-10.00', 'major_usd').ok).toBe(false)
    })
  })

  describe('slugify (Cyrillic-to-Latin)', () => {
    it('transliterates Cyrillic titles into URL-safe ASCII slugs', () => {
      expect(slugifyCatalogTitle('Мужская стрижка')).toBe('muzhskaya-strizhka')
      expect(slugifyCatalogTitle('Окрашивание & Укладка (VIP)')).toBe('okrashivanie-ukladka-vip')
      expect(isValidCatalogSlug('muzhskaya-strizhka')).toBe(true)
      expect(isValidCatalogSlug('Invalid_Slug!')).toBe(false)
    })
  })

  describe('csvSanitizer (OWASP CSV Injection defense)', () => {
    it('prefixes dangerous spreadsheet formula starters with a single quote', () => {
      expect(sanitizeCsvCell('=CMD|\' /C calc\'!A0')).toBe("'=CMD|' /C calc'!A0")
      expect(sanitizeCsvCell('+2+3')).toBe("'+2+3")
      expect(sanitizeCsvCell('-10')).toBe("'-10")
      expect(sanitizeCsvCell('@SUM(A1:A2)')).toBe("'@SUM(A1:A2)")
      expect(sanitizeCsvCell('\t=1+1')).toBe("'\t=1+1")
      expect(sanitizeCsvCell('  =HYPERLINK("http://evil")')).toBe('\'  =HYPERLINK("http://evil")')
      expect(sanitizeCsvCell('Classic Haircut')).toBe('Classic Haircut')
    })

    it('round-trips CSV serialization and parsing safely', () => {
      const csv = serializeCsv(
        ['title', 'notes'],
        [
          { title: 'Cut, Wash & Dry', notes: '=1+1' },
          { title: 'Beard Trim', notes: 'Line "quote" ok' },
        ],
      )
      expect(csv).toContain("'=1+1")
      const parsed = parseCsvRecords(csv)
      expect(parsed).toHaveLength(2)
      expect(parsed[0].title).toBe('Cut, Wash & Dry')
      expect(parsed[0].notes).toBe("'=1+1")
      expect(encodeCsvField('a,b')).toBe('"a,b"')
    })
  })

  describe('markdownToLexical (XSS sanitization + Lexical structure)', () => {
    it('strips script/iframe/raw HTML tags and blocks javascript: URLs', () => {
      const hostile =
        '# Service\n\n<script>alert(1)</script><iframe src="https://evil.test"></iframe>**Safe** [Click](javascript:alert(2)) [Docs](https://example.com)'
      expect(stripUnsafeHtml(hostile)).not.toContain('<script')
      expect(stripUnsafeHtml(hostile)).not.toContain('<iframe')

      const lexical = markdownToLexical(hostile)
      const serialized = JSON.stringify(lexical)
      expect(serialized).not.toContain('alert(1)')
      expect(serialized).not.toContain('javascript:')
      expect(serialized).toContain('https://example.com')

      const roundTrip = lexicalToPlainMarkdown(lexical)
      expect(roundTrip).toContain('# Service')
      expect(roundTrip).toContain('**Safe**')
      expect(roundTrip).toContain('[Docs](https://example.com)')
    })
  })

  describe('tempRefGraph & planValidator', () => {
    it('rejects empty plans (N=0) and oversized plans (N>2000)', () => {
      const empty = validateCatalogImportPlan({ schemaVersion: 1, entities: {} })
      expect(empty.valid).toBe(false)
      expect(empty.errors[0]?.code).toBe('EMPTY_IMPORT_PLAN')

      const oversizedProducts = Array.from({ length: 2001 }, (_, i) => ({
        title: `Service ${i}`,
        slug: `service-${i}`,
        priceInUSD: 1000,
      }))
      const over = validateCatalogImportPlan({
        schemaVersion: 1,
        entities: { products: oversizedProducts },
      })
      expect(over.valid).toBe(false)
      expect(over.errors[0]?.code).toBe('BATCH_LIMIT_EXCEEDED')
    })

    it('rejects forbidden feedTokenVersion, DISCOUNT+package veto, unresolved tempRef, and invalid deposits', () => {
      const res = validateCatalogImportPlan({
        schemaVersion: 1,
        entities: {
          resources: [{ tempRef: 'r1', name: 'Chair 1', feedTokenVersion: 99 }],
          products: [
            {
              title: 'Bad Deposit',
              slug: 'bad-deposit',
              priceInUSD: 5000,
              bookable: true,
              durationMin: 45,
              paymentMode: 'DEPOSIT',
              depositAmount: 6000, // > priceInUSD
              categoryRefs: ['missing_cat'],
            },
            {
              title: 'Free Add-on',
              slug: 'free-addon',
              priceInUSD: 0,
              bookable: true,
              addOn: true,
              durationMin: 0,
              paymentMode: 'DEPOSIT',
              depositAmount: 0, // spec 014 free add-on exception -> ALLOWED
            },
          ],
          'membership-plans': [
            {
              title: 'Illegal Discount Pack',
              kind: 'discount',
              grantSource: 'package',
            },
          ],
        },
      })

      expect(res.valid).toBe(false)
      const codes = res.errors.map((e) => e.code)
      expect(codes).toContain('FORBIDDEN_FIELD_FEED_TOKEN_VERSION')
      expect(codes).toContain('INVALID_DEPOSIT')
      expect(codes).toContain('UNRESOLVED_TEMP_REF')
      expect(codes).toContain('DISCOUNT_PACKAGE_INVALID')

      // Verify free add-on row passed cleanly
      const freeRow = res.rows.find((r) => r.key === 'free-addon')
      expect(freeRow?.action).toBe('create')
    })

    it('detects duplicate tempRef declarations', () => {
      const g = validateTempRefGraph({
        categories: [
          { tempRef: 'dup', title: 'A' },
          { tempRef: 'dup', title: 'B' },
        ],
      })
      expect(g.errors.some((e) => e.code === 'DUPLICATE_KEY_IN_PLAN')).toBe(true)
    })
  })

  describe('xlsxTemplate generator', () => {
    it('generates a valid .xlsx workbook with frozen header and Excel dataValidations', async () => {
      const buf = await generateCatalogTemplateXlsx({
        categorySlugs: ['haircuts', 'beard-care'],
        shopTimeZone: 'America/New_York',
      })
      expect(buf.byteLength).toBeGreaterThan(2000)

      // Inspect OOXML inside zip
      const entries = unzipSync(new Uint8Array(buf))
      const sheet1Xml = strFromU8(entries['xl/worksheets/sheet1.xml'])
      expect(sheet1Xml).toContain('ySplit="1"')
      expect(sheet1Xml).toContain('state="frozen"')
      expect(sheet1Xml).toContain('<dataValidations')
      expect(sheet1Xml).toContain('NONE,FULL_PREPAYMENT,DEPOSIT')
      expect(sheet1Xml).toContain('haircuts,beard-care')

      // Verify read-excel-file/node parses generated workbook cleanly
      const parsed = await readSheet(buf, 'Services')
      expect(parsed.length).toBeGreaterThanOrEqual(4)
      expect(parsed[0]).toContain('title')
      expect(parsed[0]).toContain('paymentMode')
    })
  })
})
