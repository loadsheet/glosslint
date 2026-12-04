// Reads a glossary from what a reader pastes into the viewer's field: `owner/repo` or `owner/repo/folder`, a GitHub link to a repo, folder or
// file, or the link to any Markdown file whose server allows the browser to read it. GitHub's raw files allow every
// origin, and its trees API answers 60 requests an hour without a token, which finds a glossary that isn't at the root.
import type { GlossarySource } from './model.ts'

const RAW = 'https://raw.githubusercontent.com'
const GLOSSARY = '.agents/glossary.md'
/** Folders whose glossaries are test data, skipped when a repo has others. */
const SKIP = /(?:^|\/)(?:node_modules|tests?|fixtures|__fixtures__)\//

interface GitHubFile { owner: string, repo: string, ref: string, path: string }
interface GitHubFolder { owner: string, repo: string, ref: string, dir: string }

export type Parsed =
  | { file: GitHubFile }
  | { folder: GitHubFolder }
  | { url: string }
  | { bad: true }

/** What the field holds: a GitHub file, a GitHub repo or folder to look in, another URL, or nothing to read. */
function parseSource(input: string): Parsed {
  const value = input.trim()
  // GitHub owners have no dots, so `owner/…` can't be a host name.
  const short = value.match(/^([\w-]+)\/([\w.-]+)((?:\/[^/\s]+)*)\/?$/)
  if (short) {
    const [, owner, name, rest] = short as [string, string, string, string] // all three groups always match
    const repo = name.replace(/\.git$/, '')
    const path = rest.slice(1)
    if (path.endsWith('.md')) return { file: { owner, repo, ref: 'HEAD', path } }
    return { folder: { owner, repo, ref: 'HEAD', dir: path } }
  }
  let url: URL
  try {
    url = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`)
  }
  catch {
    return { bad: true }
  }
  if (!url.hostname.includes('.')) return { bad: true }
  const parts = url.pathname.split('/').filter(Boolean)
  if (/^(?:www\.)?github\.com$/.test(url.hostname)) {
    const [owner, name, kind, ref, ...rest] = parts
    if (!owner || !name) return { bad: true }
    const repo = name.replace(/\.git$/, '')
    if ((kind === 'blob' || kind === 'raw') && ref && rest.length) return { file: { owner, repo, ref, path: rest.join('/') } }
    if (kind === 'tree' && ref) return { folder: { owner, repo, ref, dir: rest.join('/') } }
    return { folder: { owner, repo, ref: 'HEAD', dir: '' } }
  }
  if (url.hostname === 'raw.githubusercontent.com' && parts.length > 3) {
    const [owner, repo, ref, ...rest] = parts as [string, string, string, ...string[]] // parts.length > 3
    return { file: { owner, repo, ref, path: rest.join('/') } }
  }
  return { url: url.href }
}

/** How a GitHub file reads in the viewer, the GitHub page it links to, and its short name when it has one. */
function gitHubSource({ owner, repo, ref, path }: GitHubFile): GlossarySource {
  const glossary = path === GLOSSARY || path.endsWith(`/${GLOSSARY}`)
  const dir = glossary ? path.slice(0, -GLOSSARY.length).replace(/\/$/, '') : path
  return {
    label: `${owner}/${repo}${dir ? ` · ${dir}` : ''}`,
    href: `https://github.com/${owner}/${repo}/blob/${ref}/${path}`,
    short: glossary && ref === 'HEAD' ? shortName(owner, repo, dir) : undefined,
  }
}

// Only a name that reads back as the same folder: a folder called `notes.md` or `Team Docs` keeps its full link.
function shortName(owner: string, repo: string, dir: string) {
  const name = `${owner}/${repo}${dir ? `/${dir}` : ''}`
  const back = parseSource(name)
  return 'folder' in back && back.folder.owner === owner && back.folder.repo === repo && back.folder.dir === dir ? name : undefined
}

/** A link in a message: a page of the docs, or a file to open. */
export interface MessageItem { text: string, href: string, file?: GitHubFile }

/** Why nothing loaded, in two lines: what happened, then what to do. `items` are files to pick from. */
export interface SourceMessage {
  title: string
  detail?: string
  link?: { text: string, to: string }
  items?: MessageItem[]
}

export type Resolved = { text: string, source: GlossarySource } | { message: SourceMessage }

const notFound = (owner: string, repo: string): Resolved => ({
  message: {
    title: `Not found: ${owner}/${repo}`,
    detail: 'Private repos can’t be read from here.',
    link: { text: 'Paste the file into the playground', to: '/playground' },
  },
})

// A failed answer comes back with its status instead of throwing, and nothing is retried: a 403 or 429 from GitHub
// means its hourly limit is used up.
const answer = { ignoreResponseError: true, retry: 0 } as const
const readText = (url: string) => $fetch.raw<string>(url, { ...answer, responseType: 'text' })

export async function readGitHubFile(file: GitHubFile): Promise<Resolved> {
  const response = await readText(`${RAW}/${file.owner}/${file.repo}/${file.ref}/${file.path}`)
  if (response.status === 404) return notFound(file.owner, file.repo)
  if (!response.ok) return { message: { title: `GitHub answered ${response.status}` } }
  return { text: response._data ?? '', source: gitHubSource(file) }
}

// The file paths in a GitHub git tree response. Entries without a string path are left out.
function treePaths(body: unknown): string[] {
  if (typeof body !== 'object' || body === null || !('tree' in body) || !Array.isArray(body.tree)) return []
  return body.tree.flatMap((entry: unknown) =>
    typeof entry === 'object' && entry !== null && 'path' in entry && typeof entry.path === 'string' ? [entry.path] : [])
}

async function readGitHubFolder({ owner, repo, ref, dir }: GitHubFolder): Promise<Resolved> {
  const path = `${dir ? `${dir}/` : ''}${GLOSSARY}`
  const response = await readText(`${RAW}/${owner}/${repo}/${ref}/${path}`)
  if (response.ok) return { text: response._data ?? '', source: gitHubSource({ owner, repo, ref, path }) }

  const tree = await $fetch.raw<unknown>(`https://api.github.com/repos/${owner}/${repo}/git/trees/${ref}?recursive=1`, answer)
  if (tree.status === 403 || tree.status === 429)
    return { message: { title: 'GitHub’s hourly limit is used up', detail: 'Paste the file’s link instead of the repo.' } }
  if (!tree.ok) return notFound(owner, repo)
  const all = treePaths(tree._data).filter(found => found.endsWith(GLOSSARY) && (!dir || found.startsWith(`${dir}/`)))
  const kept = all.filter(found => !SKIP.test(found))
  const paths = (kept.length ? kept : all).sort()
  if (!paths.length) return { message: { title: `No ${GLOSSARY} in ${owner}/${repo}`, detail: 'Paste the file’s link if it has another name.' } }
  if (paths.length === 1) return readGitHubFile({ owner, repo, ref, path: paths[0]! })
  return {
    message: {
      title: `${paths.length} glossaries in ${owner}/${repo}`,
      items: paths.map((found) => {
        const file = { owner, repo, ref, path: found }
        const source = gitHubSource(file)
        return { text: source.label.split(' · ')[1] ?? `${owner}/${repo}`, href: source.href, file }
      }),
    },
  }
}

async function readUrl(url: string): Promise<Resolved> {
  const host = new URL(url).hostname
  let response: Awaited<ReturnType<typeof readText>>
  try {
    response = await readText(url)
  }
  catch {
    return { message: { title: `Can’t read ${host} from the browser`, detail: 'The server has to allow it (CORS). Files on GitHub work.' } }
  }
  if (!response.ok) return { message: { title: `${host} answered ${response.status}` } }
  const text = response._data ?? ''
  if (response.headers.get('content-type')?.includes('html') || /^\s*<(?:!doctype|html)/i.test(text))
    return { message: { title: 'That’s a web page, not a Markdown file', detail: 'Paste the raw file’s link.' } }
  return { text, source: { label: host, href: url } }
}

/** Reads the glossary the field points at, or says why it can't. */
export async function resolveSource(input: string): Promise<Resolved> {
  const parsed = parseSource(input)
  if ('bad' in parsed) return { message: { title: 'Paste a GitHub repo or a glossary.md link' } }
  try {
    if ('file' in parsed) return await readGitHubFile(parsed.file)
    if ('folder' in parsed) return await readGitHubFolder(parsed.folder)
    return await readUrl(parsed.url)
  }
  catch {
    return { message: { title: 'Couldn’t reach GitHub', detail: 'Check the connection and press Enter again.' } }
  }
}
