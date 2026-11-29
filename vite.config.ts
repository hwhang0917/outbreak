// The build's own files for crawlers, written from where the site is published (.env, or the deploy's environment):
// robots.txt, a sitemap, and .well-known/security.txt.

import { defineConfig, loadEnv, type Plugin } from 'vite'

// security.txt must say when it stops being current: this long after the build, so every deploy renews it.
const SECURITY_TXT_DAYS = 365
const DAY_MS = 24 * 60 * 60 * 1000

function need(env: Record<string, string>, key: string): string {
  const value = env[key]?.replace(/\/+$/, '')
  if (!value) throw new Error(`${key} is not set: put it in .env or the environment`)
  return value
}

function crawlerFiles(site: string, repo: string): Plugin {
  return {
    name: 'crawler-files',
    apply: 'build',
    generateBundle() {
      const built = new Date()
      const files: Record<string, string> = {
        'robots.txt': `User-agent: *\nAllow: /\n\nSitemap: ${site}/sitemap.xml\n`,
        'sitemap.xml': `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <url><loc>${site}/</loc><lastmod>${built.toISOString().slice(0, 10)}</lastmod></url>\n</urlset>\n`,
        '.well-known/security.txt': `Contact: ${repo}/issues\nExpires: ${new Date(built.getTime() + SECURITY_TXT_DAYS * DAY_MS).toISOString()}\nPreferred-Languages: en, ko\nCanonical: ${site}/.well-known/security.txt\n`,
      }
      for (const [fileName, source] of Object.entries(files)) this.emitFile({ type: 'asset', fileName, source })
    },
  }
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_')
  return { plugins: [crawlerFiles(need(env, 'VITE_SITE_URL'), need(env, 'VITE_REPO_URL'))] }
})
