import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import writeXlsxFile from 'write-excel-file/node'

export interface TemplateGeneratorOptions {
  categorySlugs?: string[]
  shopTimeZone?: string
}

function escapeXmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

/**
 * Inject OOXML frozen header row (`<pane ySplit="1" state="frozen"/>`) and
 * Excel `<dataValidations>` dropdowns into sheet1.xml of the generated `.xlsx`.
 */
function patchWorksheetOoxml(xlsxBuffer: Buffer, categorySlugs: string[]): Buffer {
  const files = unzipSync(new Uint8Array(xlsxBuffer))
  const sheetKey = 'xl/worksheets/sheet1.xml'
  const sheetBytes = files[sheetKey]
  if (!sheetBytes) return xlsxBuffer

  let xml = strFromU8(sheetBytes)

  // 1. Freeze top header row
  const frozenSheetViews =
    '<sheetViews><sheetView tabSelected="1" workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>'
  if (/<sheetViews>[\s\S]*?<\/sheetViews>/.test(xml)) {
    xml = xml.replace(/<sheetViews>[\s\S]*?<\/sheetViews>/, frozenSheetViews)
  } else {
    xml = xml.replace('<sheetData>', `${frozenSheetViews}<sheetData>`)
  }

  // 2. Build OOXML <dataValidations> dropdowns for rows 2..500
  // Columns:
  // A=title, B=slug, C=category, D=priceInUSD, E=bookable, F=addOn,
  // G=durationMin, H=bufferBeforeMin, I=bufferAfterMin, J=paymentMode,
  // K=depositAmount, L=cancellationCutoffHours, M=descriptionMarkdown
  const validations: string[] = [
    `<dataValidation type="list" allowBlank="1" showInputMessage="1" showErrorMessage="1" sqref="E2:E500"><formula1>&quot;true,false&quot;</formula1></dataValidation>`,
    `<dataValidation type="list" allowBlank="1" showInputMessage="1" showErrorMessage="1" sqref="F2:F500"><formula1>&quot;true,false&quot;</formula1></dataValidation>`,
    `<dataValidation type="list" allowBlank="1" showInputMessage="1" showErrorMessage="1" sqref="J2:J500"><formula1>&quot;NONE,FULL_PREPAYMENT,DEPOSIT&quot;</formula1></dataValidation>`,
  ]

  // Category dropdown (Excel inline list max 255 chars; trim safely)
  const cleanCats = Array.from(
    new Set(categorySlugs.map((s) => s.trim()).filter((s) => s.length > 0 && !s.includes(','))),
  )
  let catList = ''
  for (const slug of cleanCats) {
    const next = catList ? `${catList},${slug}` : slug
    if (next.length > 230) break
    catList = next
  }
  if (catList) {
    validations.push(
      `<dataValidation type="list" allowBlank="1" showInputMessage="1" showErrorMessage="0" sqref="C2:C500"><formula1>&quot;${escapeXmlAttr(catList)}&quot;</formula1></dataValidation>`,
    )
  }

  const dvBlock = `<dataValidations count="${validations.length}">${validations.join('')}</dataValidations>`
  if (xml.includes('</sheetData>')) {
    xml = xml.replace('</sheetData>', `</sheetData>${dvBlock}`)
  }

  files[sheetKey] = strToU8(xml)
  const zipped = zipSync(files, { level: 6 })
  return Buffer.from(zipped)
}

/**
 * Generate a ready-to-fill `.xlsx` catalog template with frozen headers,
 * Excel dropdown validations, example rows, and an Instructions sheet.
 */
export async function generateCatalogTemplateXlsx(
  opts?: TemplateGeneratorOptions,
): Promise<Buffer> {
  const categorySlugs = opts?.categorySlugs ?? ['haircuts', 'grooming', 'add-ons']
  const shopTimeZone = opts?.shopTimeZone ?? 'UTC'

  const servicesHeader = [
    { value: 'title', fontWeight: 'bold' as const },
    { value: 'slug', fontWeight: 'bold' as const },
    { value: 'category', fontWeight: 'bold' as const },
    { value: 'priceInUSD', fontWeight: 'bold' as const },
    { value: 'bookable', fontWeight: 'bold' as const },
    { value: 'addOn', fontWeight: 'bold' as const },
    { value: 'durationMin', fontWeight: 'bold' as const },
    { value: 'bufferBeforeMin', fontWeight: 'bold' as const },
    { value: 'bufferAfterMin', fontWeight: 'bold' as const },
    { value: 'paymentMode', fontWeight: 'bold' as const },
    { value: 'depositAmount', fontWeight: 'bold' as const },
    { value: 'cancellationCutoffHours', fontWeight: 'bold' as const },
    { value: 'descriptionMarkdown', fontWeight: 'bold' as const },
  ]

  const sampleCat = categorySlugs[0] || 'haircuts'
  const exampleRows = [
    [
      { type: String, value: 'Classic Haircut' },
      { type: String, value: 'classic-haircut' },
      { type: String, value: sampleCat },
      { type: Number, value: 45 },
      { type: String, value: 'true' },
      { type: String, value: 'false' },
      { type: Number, value: 45 },
      { type: Number, value: 0 },
      { type: Number, value: 10 },
      { type: String, value: 'NONE' },
      { type: String, value: '' },
      { type: Number, value: 3 },
      { type: String, value: 'Precision cut, hot towel finish, and styling.' },
    ],
    [
      { type: String, value: 'Full Color Treatment' },
      { type: String, value: 'full-color-treatment' },
      { type: String, value: sampleCat },
      { type: Number, value: 140 },
      { type: String, value: 'true' },
      { type: String, value: 'false' },
      { type: Number, value: 120 },
      { type: Number, value: 0 },
      { type: Number, value: 15 },
      { type: String, value: 'DEPOSIT' },
      { type: Number, value: 35 },
      { type: Number, value: 12 },
      { type: String, value: 'Full single-process color with gloss treatment.' },
    ],
    [
      { type: String, value: 'Hot Towel Finish (Add-on)' },
      { type: String, value: 'hot-towel-addon' },
      { type: String, value: sampleCat },
      { type: Number, value: 0 },
      { type: String, value: 'true' },
      { type: String, value: 'true' },
      { type: Number, value: 0 },
      { type: Number, value: 0 },
      { type: Number, value: 0 },
      { type: String, value: 'NONE' },
      { type: String, value: '' },
      { type: Number, value: 3 },
      { type: String, value: 'Complimentary hot towel add-on included in slot.' },
    ],
  ]

  const instructionsSheet = [
    [{ value: 'Undreseller Catalog Import Template', fontWeight: 'bold' as const }, { value: '' }],
    [{ value: 'Shop Timezone', fontWeight: 'bold' as const }, { value: shopTimeZone }],
    [{ value: 'Currency', fontWeight: 'bold' as const }, { value: 'USD (major dollars, e.g. 45 or 45.50)' }],
    [
      { value: 'Payment Modes', fontWeight: 'bold' as const },
      { value: 'NONE (pay on site), FULL_PREPAYMENT (Stripe), DEPOSIT (requires depositAmount > 0 and <= priceInUSD)' },
    ],
    [
      { value: 'Draft Safety', fontWeight: 'bold' as const },
      { value: 'All imported services land as drafts until published in /admin/catalog-import.' },
    ],
    [
      { value: 'Existing Categories', fontWeight: 'bold' as const },
      { value: categorySlugs.join(', ') || '(none yet — new slugs will be created automatically)' },
    ],
  ]

  const rawBuffer = await writeXlsxFile([
    {
      sheet: 'Services',
      data: [servicesHeader, ...exampleRows],
      columns: [
        { width: 28 },
        { width: 24 },
        { width: 18 },
        { width: 14 },
        { width: 12 },
        { width: 10 },
        { width: 14 },
        { width: 16 },
        { width: 16 },
        { width: 18 },
        { width: 15 },
        { width: 22 },
        { width: 42 },
      ],
    },
    {
      sheet: 'Instructions',
      data: instructionsSheet,
      columns: [{ width: 24 }, { width: 64 }],
    },
  ]).toBuffer()

  return patchWorksheetOoxml(Buffer.from(rawBuffer), categorySlugs)
}
