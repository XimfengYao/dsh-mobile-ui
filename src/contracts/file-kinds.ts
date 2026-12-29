export type WorkspacePreviewKind = 'image' | 'pdf' | 'markdown' | 'html' | 'table' | 'code' | 'binary'

const IMAGE_EXT = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'ico', 'avif'])
const TABLE_EXT = new Set(['csv', 'tsv'])
const IMAGE_MIME: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', bmp: 'image/bmp', ico: 'image/x-icon', avif: 'image/avif' }
const CODE_EXT = new Set([
  'txt', 'text', 'log', 'json', 'jsonc', 'json5', 'yaml', 'yml', 'toml', 'xml', 'ini', 'cfg', 'conf', 'properties', 'env',
  'js', 'mjs', 'cjs', 'jsx', 'ts', 'mts', 'cts', 'tsx', 'css', 'scss', 'less', 'sass', 'vue', 'svelte', 'astro',
  'py', 'pyi', 'rb', 'go', 'rs', 'java', 'kt', 'kts', 'scala', 'swift', 'c', 'h', 'cc', 'cpp', 'cxx', 'hpp', 'hh', 'cs', 'php',
  'sh', 'bash', 'zsh', 'fish', 'ps1', 'psm1', 'bat', 'cmd', 'sql', 'graphql', 'gql', 'proto', 'dockerfile', 'makefile', 'cmake',
  'gradle', 'lua', 'r', 'dart', 'ex', 'exs', 'erl', 'clj', 'hs', 'zig', 'nim', 'asm', 's', 'tex', 'diff', 'patch', 'ignore', 'gitignore', 'editorconfig',
])
const CODE_NAMES = new Set(['dockerfile', 'makefile', 'cmakelists.txt', 'license', 'licence', 'readme', 'changelog', 'notice', 'authors', 'gitignore', 'gitattributes', 'editorconfig', 'env', 'procfile', 'jenkinsfile', 'gemfile', 'rakefile'])

/** Classify a workspace filename for safe read-only preview. SVG is kept as binary because it can carry active content. */
export function workspaceFileInfo(name: string): { ext: string; kind: WorkspacePreviewKind; mime: string; isText: boolean } {
  const base = name.replace(/\\/g, '/').split('/').pop() ?? ''
  const lower = base.toLowerCase()
  const ext = lower.includes('.') ? lower.split('.').pop() ?? '' : ''
  if (IMAGE_EXT.has(ext)) return { ext, kind: 'image', mime: IMAGE_MIME[ext] ?? 'application/octet-stream', isText: false }
  if (ext === 'pdf') return { ext, kind: 'pdf', mime: 'application/pdf', isText: false }
  if (['md', 'markdown', 'mdx'].includes(ext)) return { ext, kind: 'markdown', mime: 'text/markdown; charset=utf-8', isText: true }
  if (['html', 'htm'].includes(ext)) return { ext, kind: 'html', mime: 'text/html; charset=utf-8', isText: true }
  if (TABLE_EXT.has(ext)) return { ext, kind: 'table', mime: 'text/plain; charset=utf-8', isText: true }
  if (CODE_EXT.has(ext) || (!ext && CODE_NAMES.has(lower))) return { ext: ext || lower, kind: 'code', mime: 'text/plain; charset=utf-8', isText: true }
  return { ext, kind: 'binary', mime: 'application/octet-stream', isText: false }
}
