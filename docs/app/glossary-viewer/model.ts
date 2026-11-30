// What the glossary viewer shows of a glossary file: its title, intro and file rules as the file writes them, its own
// terms and the preset terms apart, and the problems `glosslint doctor` reports. The docs page, the playground tab and
// any other host read a file with `loadGlossary` and give the result to `<GlossaryViewer>`.
import { BLOCKING, type GlossaryProblem, readGlossary } from '../../../src/glossary-text.ts'
import { check, createMatcher } from '../../../src/matcher.ts'
import inclusive from '../../../src/presets/inclusive.ts'
import tech from '../../../src/presets/tech.ts'
import type { Avoid, CaseStyle, Corpus, Finding, Matcher, Term } from '../../../src/types.ts'

/** Where a glossary came from, as the header links it: `words-with-agents/glosslint · examples/basic`. */
export interface GlossarySource {
  label: string
  href: string
  /** `owner/repo` or `owner/repo/folder`, for a repo's `.agents/glossary.md` on its default branch. */
  short?: string
}

export interface LoadedGlossary {
  title: string
  intro: string
  /** The file rules as written: `Presets`, `Allow` and `Casing`. */
  fields: Partial<Record<'Presets' | 'Allow' | 'Casing', string>>
  problems: GlossaryProblem[]
  source?: GlossarySource
  /** A problem from G004 to G008 leaves no corpus, so the viewer shows only the problems. */
  blocked: boolean
  corpus?: Corpus
  matcher?: Matcher
  /** The file's own terms, by name. */
  own: Term[]
  /** The terms the presets add, by name. Search finds them; the list doesn't show them. */
  extra: Term[]
}

const TECH = new Set(tech.terms)
const INCLUSIVE = new Set(inclusive.terms)

/** The preset a term comes from, or `undefined` for the file's own terms. */
export const originOf = (term: Term) => TECH.has(term) ? 'tech' : INCLUSIVE.has(term) ? 'inclusive' : undefined

export const isBlocking = (problem: GlossaryProblem) => BLOCKING.has(problem.code)

const byName = (a: Term, b: Term) => a.term.localeCompare(b.term, 'en', { sensitivity: 'base' })

// The title, intro and file rules, from the lines between `# Title` and the first `##`, skipping HTML comments.
function headOf(text: string): Pick<LoadedGlossary, 'title' | 'intro' | 'fields'> {
  const lines = text.split(/\r?\n/)
  const at = lines.findIndex(line => /^#\s/.test(line))
  const intro: string[] = []
  const fields: LoadedGlossary['fields'] = {}
  let comment = false
  for (const line of at < 0 ? [] : lines.slice(at + 1)) {
    if (/^##\s/.test(line)) break
    if (comment) {
      comment = !line.includes('-->')
      continue
    }
    if (line.trim().startsWith('<!--')) {
      comment = !line.includes('-->')
      continue
    }
    const field = line.match(/^(Presets|Allow|Casing):\s*(.*)$/)
    if (field) fields[field[1] as keyof LoadedGlossary['fields']] = field[2]!.trim()
    else if (!Object.keys(fields).length) intro.push(line)
  }
  return { title: at < 0 ? '' : lines[at]!.replace(/^#\s+/, '').trim(), intro: intro.join(' ').trim(), fields }
}

export function loadGlossary(text: string, source?: GlossarySource): LoadedGlossary {
  const { problems, corpus } = readGlossary(text)
  const base = { ...headOf(text), problems, source }
  if (!corpus) return { ...base, blocked: true, own: [], extra: [] }
  const own: Term[] = []
  const extra: Term[] = []
  for (const term of corpus.terms) (originOf(term) ? extra : own).push(term)
  return { ...base, blocked: false, corpus, matcher: createMatcher(corpus), own: own.sort(byName), extra: extra.sort(byName) }
}

export const avoidsOf = (term: Term): Avoid[] => (term.avoid ?? []).map(avoid => typeof avoid === 'string' ? { word: avoid } : avoid)

/** The findings about `term` in one of its bad examples, to underline them. */
export function badHits(glossary: LoadedGlossary, term: Term, example: string): Finding[] {
  if (!glossary.matcher) return []
  return check(glossary.matcher, example, 'sentence').filter(finding => finding.term === term || finding.term.term === term.term)
}

/** `text` cut at the findings, so a template can underline the reported parts. */
export function splitAt(text: string, findings: Finding[]): { text: string, fix?: string }[] {
  const parts: { text: string, fix?: string }[] = []
  let at = 0
  for (const finding of [...findings].sort((a, b) => a.start - b.start)) {
    if (finding.start < at) continue
    if (finding.start > at) parts.push({ text: text.slice(at, finding.start) })
    parts.push({ text: text.slice(finding.start, finding.end), fix: finding.fix?.replace ?? '' })
    at = finding.end
  }
  if (at < text.length) parts.push({ text: text.slice(at) })
  return parts
}

function write(term: string, style: CaseStyle, first: boolean): string {
  if (style === 'as-written') return term
  if (style === 'title') return term.replace(/\b\p{L}/gu, char => char.toUpperCase())
  if (style === 'upper') return term.toUpperCase()
  const lower = term.toLowerCase()
  return style === 'sentence' && first ? lower[0]!.toUpperCase() + lower.slice(1) : lower
}

/**
 * How a term that changes by place is written in labels, headers and sentences, from its own and the file's Casing.
 * Places with the same form share a part: `[{ form: "Ride history", places: ["labels", "headers"] }, …]`.
 */
export function casingOf(term: Term, corpus: Corpus | undefined): { form: string, places: string[] }[] {
  if ((term.case ?? (term.casing ? 'context' : undefined)) !== 'context') return []
  const file = corpus?.casing ?? {}
  const own = term.casing ?? {}
  const label = own.label ?? file.label ?? 'title'
  const styles: [string, CaseStyle][] = [
    ['labels', label],
    ['headers', own.header ?? own.label ?? file.header ?? label],
    ['sentences', own.sentence ?? file.sentence ?? 'sentence'],
  ]
  const forms = new Map<string, string[]>()
  for (const [places, style] of styles) {
    const form = write(term.term, style, places !== 'sentences')
    forms.set(form, [...forms.get(form) ?? [], places])
  }
  return [...forms].map(([form, places]) => ({ form, places }))
}

const PRESET_HINT: Record<string, string> = {
  tech: 'tech fixes names: Github → GitHub.',
  inclusive: 'inclusive swaps words: whitelist → allowlist.',
}

/** One plain line per file rule, for someone who has never read the format, with an example from the file itself. */
export function ruleHints(glossary: LoadedGlossary): Record<'Presets' | 'Allow' | 'Casing', string> {
  const { fields, own, corpus } = glossary
  const names = (fields.Presets ?? '').split(',').map(name => name.trim()).filter(name => PRESET_HINT[name])
  const presets = ['Built-in lists checked on top of this file.', ...names.map(name => PRESET_HINT[name]), 'Not listed below; search finds them.'].join(' ')

  const avoided = own.flatMap(term => avoidsOf(term).map(avoid => avoid.word.toLowerCase()))
  let allow = 'Phrases that always pass, even when a word inside is flagged on its own. It adds no term.'
  for (const phrase of (fields.Allow ?? '').split(',').map(part => part.trim().toLowerCase()).filter(Boolean)) {
    const word = avoided.find(avoid => avoid !== phrase && ` ${phrase} `.includes(` ${avoid} `))
    if (word) {
      allow = `Phrases that always pass. “${phrase}” is fine; “${word}” alone is still flagged. It adds no term.`
      break
    }
  }

  let casing = ''
  const byPlace = own.find(term => term.case === 'context')
  if (byPlace) {
    const file = corpus?.casing ?? {}
    const label = file.label ?? 'title'
    casing = `Capitals for terms that change by place: ${write(byPlace.term, label, true)} on a button, ${write(byPlace.term, file.header ?? label, true)} in a table header, ${write(byPlace.term, file.sentence ?? 'sentence', false)} in a sentence.`
    const fixed = own.find(term => term.case === 'exact' && /\p{Lu}/u.test(term.term)) ?? own.find(term => term.case === 'exact')
    if (fixed) casing += ` Fixed names like ${fixed.term} ignore it.`
  }
  return { Presets: presets, Allow: allow, Casing: casing }
}

/** How well `term` answers `query`, lowercased: 3 exact, 2 prefix, 1 contains, 0 not at all. */
export function score(term: Term, query: string): number {
  const haystack = [term.term, ...term.abbr ?? [], ...avoidsOf(term).map(avoid => avoid.word), ...Object.values(term.translations ?? {})]
  let best = 0
  for (const text of haystack) {
    const lower = text.toLowerCase()
    best = Math.max(best, lower === query ? 3 : lower.startsWith(query) ? 2 : lower.includes(query) ? 1 : 0)
  }
  return best
}

export const slugOf = (text: string) => text.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '')
