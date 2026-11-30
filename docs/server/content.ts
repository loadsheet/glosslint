import cms from 'vite-hub/cms'
import { defineContent } from 'vite-hub/content'
import { docsCollection } from 'vite-hub/docs'

// The ViteHub Console edits the docs pages. A save commits to a draft branch of words-with-agents/glosslint, and a publish opens a
// pull request into main. Both sign in to GitHub as the loadsheet CMS GitHub App (VITEHUB_GITHUB_APP_ID and
// VITEHUB_GITHUB_PRIVATE_KEY on the Worker).
export default defineContent({
  extends: [cms, { repo: 'words-with-agents/glosslint', publish: 'pr' }],
  collections: { docs: docsCollection({ path: 'docs/content/**/*.md' }) },
  // The repository is public, so anyone reads published pages: /llms.txt, /sitemap.md, Markdown copies and /mcp.
  access: 'public',
  // Drafts, saves and publishes come only from the Console, with a request signed for a member of the linked project.
  authorize: ({ user }) => Boolean(user),
})
