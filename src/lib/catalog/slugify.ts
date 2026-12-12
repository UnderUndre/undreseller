const CYRILLIC_MAP: Record<string, string> = {
  а: 'a',
  б: 'b',
  в: 'v',
  г: 'g',
  д: 'd',
  е: 'e',
  ё: 'yo',
  ж: 'zh',
  з: 'z',
  и: 'i',
  й: 'y',
  к: 'k',
  л: 'l',
  м: 'm',
  н: 'n',
  о: 'o',
  п: 'p',
  р: 'r',
  с: 's',
  т: 't',
  у: 'u',
  ф: 'f',
  х: 'kh',
  ц: 'ts',
  ч: 'ch',
  ш: 'sh',
  щ: 'shch',
  ъ: '',
  ы: 'y',
  ь: '',
  э: 'e',
  ю: 'yu',
  я: 'ya',
  // Ukrainian / Kazakh / Belarusian extras
  і: 'i',
  ї: 'yi',
  є: 'ye',
  ґ: 'g',
  ў: 'u',
  ә: 'a',
  ғ: 'g',
  қ: 'k',
  ң: 'n',
  ө: 'o',
  ұ: 'u',
  ү: 'u',
  һ: 'h',
}

/**
 * Deterministic Cyrillic-to-Latin transliterator + URL-safe lowercase ASCII slugifier.
 * Example: "Мужская стрижка" -> "muzhskaya-strizhka"
 */
export function slugifyCatalogTitle(input: string): string {
  const lower = input.normalize('NFKD').toLowerCase()
  let transliterated = ''
  for (const ch of lower) {
    if (ch in CYRILLIC_MAP) {
      transliterated += CYRILLIC_MAP[ch]
    } else {
      transliterated += ch
    }
  }

  return transliterated
    .replace(/[\u0300-\u036f]/g, '') // strip Latin diacritics
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-')
    .slice(0, 140)
}

export function isValidCatalogSlug(slug: string): boolean {
  return /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) && slug.length <= 160
}
