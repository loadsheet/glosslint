// Glossary prose is inline Markdown: `code`, **bold**, links. Each text is parsed once by Comark and shared by every
// entry that shows it. A text that isn't one paragraph of inline Markdown (a list, a heading, raw HTML) stays plain.
import { createMarkdownParser, type Node } from 'comark'

const parse = createMarkdownParser()
const parsed = new Map<string, Promise<Node[] | undefined>>()
const inline = new Set(['code', 'strong', 'em', 'a', 'del', 'br'])

const isInline = (node: Node): boolean =>
  typeof node === 'string' || (inline.has(node[0]!) && !node[1].$ && node.slice(2).every(child => isInline(child as Node)))

async function parseText(text: string) {
  const [p, ...rest] = (await parse(text)).nodes
  if (rest.length || !Array.isArray(p) || p[0] !== 'p' || p[1].$) return undefined
  const children = p.slice(2) as Node[]
  return children.every(isInline) ? children : undefined
}

export function parseInline(text: string) {
  let nodes = parsed.get(text)
  if (!nodes) parsed.set(text, nodes = parseText(text))
  return nodes
}
