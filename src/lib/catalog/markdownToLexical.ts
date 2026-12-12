/**
 * Pure, deterministic Markdown -> Payload Lexical JSON converter.
 *
 * Security (SEC-019):
 * - Strips `<script>`, `<iframe>`, `<style>`, `<object>`, `<embed>` blocks AND
 *   all raw HTML tags before parsing so stored XSS can never enter Lexical state.
 * - Links allow only `https:`, `http:`, `mailto:`, or root-relative `/` URLs
 *   (`javascript:` / `data:` URLs are stripped to plain text).
 */

interface LexicalTextNode {
  type: 'text'
  detail: number
  format: number
  mode: 'normal'
  style: string
  text: string
  version: 1
}

interface LexicalLinkNode {
  type: 'link'
  children: LexicalTextNode[]
  direction: 'ltr'
  fields: {
    linkType: 'custom'
    newTab: boolean
    url: string
  }
  format: ''
  indent: 0
  version: 3
}

type InlineNode = LexicalTextNode | LexicalLinkNode

export interface LexicalRootState {
  root: {
    type: 'root'
    children: Record<string, unknown>[]
    direction: 'ltr'
    format: ''
    indent: 0
    version: 1
  }
}

const FORMAT_BOLD = 1
const FORMAT_ITALIC = 2

export function stripUnsafeHtml(input: string): string {
  return input
    .replace(/<(script|iframe|style|object|embed|svg|math)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<(script|iframe|style|object|embed|svg|math)\b[^>]*\/?>/gi, '')
    .replace(/<\/?[a-zA-Z][^>]*>/g, '')
    .trim()
}

function isSafeLinkUrl(url: string): boolean {
  const trimmed = url.trim()
  if (trimmed.startsWith('/')) return true
  try {
    const parsed = new URL(trimmed)
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' || parsed.protocol === 'mailto:'
  } catch {
    return false
  }
}

function makeTextNode(text: string, format = 0): LexicalTextNode {
  return {
    type: 'text',
    detail: 0,
    format,
    mode: 'normal',
    style: '',
    text,
    version: 1,
  }
}

function parseInlineMarkdown(line: string): InlineNode[] {
  const nodes: InlineNode[] = []
  // Match [label](url), **bold**, __bold__, *italic*, _italic_
  const tokenRe = /(\[([^\]]+)\]\(([^)]+)\)|\*\*([^*]+)\*\*|__([^_]+)__|\*([^*]+)\*|_([^_]+)_)/g
  let lastIndex = 0
  let match: RegExpExecArray | null

  while ((match = tokenRe.exec(line)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(makeTextNode(line.slice(lastIndex, match.index)))
    }
    if (match[2] !== undefined && match[3] !== undefined) {
      const label = match[2]
      const url = match[3].trim()
      if (isSafeLinkUrl(url)) {
        nodes.push({
          type: 'link',
          children: [makeTextNode(label)],
          direction: 'ltr',
          fields: {
            linkType: 'custom',
            newTab: url.startsWith('http'),
            url,
          },
          format: '',
          indent: 0,
          version: 3,
        })
      } else {
        nodes.push(makeTextNode(label))
      }
    } else if (match[4] !== undefined || match[5] !== undefined) {
      nodes.push(makeTextNode(match[4] ?? match[5], FORMAT_BOLD))
    } else if (match[6] !== undefined || match[7] !== undefined) {
      nodes.push(makeTextNode(match[6] ?? match[7], FORMAT_ITALIC))
    }
    lastIndex = tokenRe.lastIndex
  }

  if (lastIndex < line.length) {
    nodes.push(makeTextNode(line.slice(lastIndex)))
  }

  return nodes.length > 0 ? nodes : [makeTextNode('')]
}

export function markdownToLexical(markdown: string): LexicalRootState {
  const safe = stripUnsafeHtml(markdown)
  const lines = safe.split(/\r?\n/)
  const children: Record<string, unknown>[] = []

  let i = 0
  while (i < lines.length) {
    const rawLine = lines[i]
    const trimmed = rawLine.trim()

    if (!trimmed) {
      i++
      continue
    }

    // Horizontal rule
    if (/^(?:-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      children.push({ type: 'horizontalrule', version: 1 })
      i++
      continue
    }

    // Headings h1..h4 (matches Products.description HeadingFeature)
    const headingMatch = /^(#{1,4})\s+(.+)$/.exec(trimmed)
    if (headingMatch) {
      const level = headingMatch[1].length
      children.push({
        type: 'heading',
        tag: `h${level}`,
        children: parseInlineMarkdown(headingMatch[2].trim()),
        direction: 'ltr',
        format: '',
        indent: 0,
        version: 1,
      })
      i++
      continue
    }

    // Unordered list
    if (/^[-*+]\s+/.test(trimmed)) {
      const listItems: Record<string, unknown>[] = []
      let itemNum = 1
      while (i < lines.length && /^[-*+]\s+/.test(lines[i].trim())) {
        const text = lines[i].trim().replace(/^[-*+]\s+/, '')
        listItems.push({
          type: 'listitem',
          children: parseInlineMarkdown(text),
          direction: 'ltr',
          format: '',
          indent: 0,
          value: itemNum++,
          version: 1,
        })
        i++
      }
      children.push({
        type: 'list',
        listType: 'bullet',
        start: 1,
        tag: 'ul',
        children: listItems,
        direction: 'ltr',
        format: '',
        indent: 0,
        version: 1,
      })
      continue
    }

    // Ordered list
    if (/^\d+\.\s+/.test(trimmed)) {
      const listItems: Record<string, unknown>[] = []
      let itemNum = 1
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        const text = lines[i].trim().replace(/^\d+\.\s+/, '')
        listItems.push({
          type: 'listitem',
          children: parseInlineMarkdown(text),
          direction: 'ltr',
          format: '',
          indent: 0,
          value: itemNum++,
          version: 1,
        })
        i++
      }
      children.push({
        type: 'list',
        listType: 'number',
        start: 1,
        tag: 'ol',
        children: listItems,
        direction: 'ltr',
        format: '',
        indent: 0,
        version: 1,
      })
      continue
    }

    // Paragraph (join contiguous plain lines)
    const paraLines: string[] = [trimmed]
    i++
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      !/^(#{1,4}\s+|[-*+]\s+|\d+\.\s+|-{3,}|\*{3,}|_{3,})/.test(lines[i].trim())
    ) {
      paraLines.push(lines[i].trim())
      i++
    }
    children.push({
      type: 'paragraph',
      children: parseInlineMarkdown(paraLines.join(' ')),
      direction: 'ltr',
      format: '',
      indent: 0,
      textFormat: 0,
      textStyle: '',
      version: 1,
    })
  }

  if (children.length === 0) {
    children.push({
      type: 'paragraph',
      children: [makeTextNode('')],
      direction: 'ltr',
      format: '',
      indent: 0,
      textFormat: 0,
      textStyle: '',
      version: 1,
    })
  }

  return {
    root: {
      type: 'root',
      children,
      direction: 'ltr',
      format: '',
      indent: 0,
      version: 1,
    },
  }
}

/** Extract plain text / simple markdown from a Payload Lexical JSON tree for catalog export. */
export function lexicalToPlainMarkdown(value: unknown): string {
  if (!value || typeof value !== 'object') return ''
  const root = (value as { root?: { children?: unknown[] } }).root
  if (!root || !Array.isArray(root.children)) return ''

  const extractInline = (nodes: unknown[]): string => {
    return nodes
      .map((node) => {
        if (!node || typeof node !== 'object') return ''
        const n = node as Record<string, unknown>
        if (n.type === 'text' && typeof n.text === 'string') {
          const fmt = typeof n.format === 'number' ? n.format : 0
          let text = n.text
          if (fmt & FORMAT_BOLD) text = `**${text}**`
          if (fmt & FORMAT_ITALIC) text = `*${text}*`
          return text
        }
        if (n.type === 'link' && Array.isArray(n.children)) {
          const label = extractInline(n.children)
          const url = (n.fields as { url?: string } | undefined)?.url
          return url ? `[${label}](${url})` : label
        }
        if (Array.isArray(n.children)) return extractInline(n.children)
        return ''
      })
      .join('')
  }

  return root.children
    .map((block) => {
      if (!block || typeof block !== 'object') return ''
      const b = block as Record<string, unknown>
      if (b.type === 'heading' && typeof b.tag === 'string' && Array.isArray(b.children)) {
        const level = Number(b.tag.replace('h', '')) || 2
        return `${'#'.repeat(Math.min(4, Math.max(1, level)))} ${extractInline(b.children)}`
      }
      if (b.type === 'list' && Array.isArray(b.children)) {
        const ordered = b.listType === 'number'
        return b.children
          .map((item, idx) => {
            const c = (item as { children?: unknown[] })?.children
            if (!Array.isArray(c)) return ''
            return ordered ? `${idx + 1}. ${extractInline(c)}` : `- ${extractInline(c)}`
          })
          .filter(Boolean)
          .join('\n')
      }
      if (b.type === 'horizontalrule') return '---'
      if (Array.isArray(b.children)) return extractInline(b.children)
      return ''
    })
    .filter((s) => s.trim().length > 0)
    .join('\n\n')
}
