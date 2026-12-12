import { strFromU8, unzipSync } from 'fflate'

function colLettersToIndex(ref: string): number {
  const match = /^([A-Z]+)/i.exec(ref)
  if (!match) return 0
  const letters = match[1].toUpperCase()
  let idx = 0
  for (let i = 0; i < letters.length; i++) {
    idx = idx * 26 + (letters.charCodeAt(i) - 64)
  }
  return Math.max(0, idx - 1)
}

/**
 * Lightweight browser-only `.xlsx` reader using `fflate` + native `DOMParser`.
 * Keeps the Payload Admin client bundle tiny (avoids bundling worker/stream shims)
 * while supporting standard OOXML workbooks (shared strings, inline strings, numbers, booleans).
 */
export async function parseXlsxInBrowser(file: File): Promise<string[][]> {
  const buffer = await file.arrayBuffer()
  const entries = unzipSync(new Uint8Array(buffer))

  const parser = new DOMParser()

  // 1. Parse optional sharedStrings.xml
  const sharedStrings: string[] = []
  const ssBytes = entries['xl/sharedStrings.xml']
  if (ssBytes) {
    const ssDoc = parser.parseFromString(strFromU8(ssBytes), 'application/xml')
    const siNodes = Array.from(ssDoc.getElementsByTagName('si'))
    for (const si of siNodes) {
      const tNodes = Array.from(si.getElementsByTagName('t'))
      sharedStrings.push(tNodes.map((t) => t.textContent ?? '').join(''))
    }
  }

  // 2. Locate first worksheet
  const sheetKey =
    entries['xl/worksheets/sheet1.xml']
      ? 'xl/worksheets/sheet1.xml'
      : Object.keys(entries)
          .filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(k))
          .sort()[0]

  if (!sheetKey || !entries[sheetKey]) {
    throw new Error('No worksheet found inside .xlsx archive')
  }

  const sheetDoc = parser.parseFromString(strFromU8(entries[sheetKey]), 'application/xml')
  const rowNodes = Array.from(sheetDoc.getElementsByTagName('row'))

  const matrix: string[][] = []
  for (const rowNode of rowNodes) {
    const cells = Array.from(rowNode.getElementsByTagName('c'))
    const rowValues: string[] = []
    let fallbackCol = 0

    for (const c of cells) {
      const refAttr = c.getAttribute('r') ?? ''
      const colIdx = refAttr ? colLettersToIndex(refAttr) : fallbackCol
      fallbackCol = colIdx + 1

      const cellType = c.getAttribute('t') ?? ''
      let text = ''

      if (cellType === 'inlineStr') {
        const tNodes = Array.from(c.getElementsByTagName('t'))
        text = tNodes.map((t) => t.textContent ?? '').join('')
      } else {
        const vNode = c.getElementsByTagName('v')[0]
        const raw = vNode?.textContent ?? ''
        if (cellType === 's') {
          const idx = Number.parseInt(raw, 10)
          text = Number.isInteger(idx) && idx >= 0 && idx < sharedStrings.length ? sharedStrings[idx] : ''
        } else if (cellType === 'b') {
          text = raw === '1' ? 'true' : 'false'
        } else {
          text = raw
        }
      }

      while (rowValues.length <= colIdx) rowValues.push('')
      rowValues[colIdx] = text.trim()
    }

    if (rowValues.some((v) => v.length > 0)) {
      matrix.push(rowValues)
    }
  }

  return matrix
}
