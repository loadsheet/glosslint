// Glossary prose is Markdown: `code`, **bold**, links. Each text is parsed once by Comark, on one line, and shared by
// every entry that shows it.
import { createMarkdownParser, type MarkdownDocument } from 'comark'

const parse = createMarkdownParser({ unwrap: true })
const parsed = new Map<string, Promise<MarkdownDocument>>()

export function parseInline(text: string) {
  let doc = parsed.get(text)
  if (!doc) parsed.set(text, doc = parse(text))
  return doc
}
