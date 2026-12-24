// Runs after `next build`. The site is authored in Next.js, but a page of links
// does not need its router or React in the browser. This step:
//   1. bundles app/client/main.tsx with Preact, keeping the lazy parts lazy;
//   2. puts the CSS and the icons inside the HTML, so first paint needs one request;
//   3. removes the Next.js scripts and the build files nothing refers to any more.
import { rename, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { basename, resolve } from 'node:path'
import { build } from 'esbuild'

const root = resolve('publish')
const local = path => resolve(root, path.replace(/^\//, ''))
const shim = file => resolve('app/client', file)

const result = await build({
    entryPoints: { main: 'app/client/main.tsx' },
    outdir: resolve(root, '_app'),
    entryNames: '[name]-[hash]',
    chunkNames: '[name]-[hash]',
    bundle: true,
    splitting: true,
    format: 'esm',
    minify: true,
    metafile: true,
    target: ['chrome92', 'firefox94', 'safari15'],
    jsx: 'automatic',
    legalComments: 'none',
    define: { 'process.env.NODE_ENV': '"production"', 'process.env.INLINE_ICONS': '"1"' },
    alias: {
        react: 'preact/compat',
        'react-dom': 'preact/compat',
        'react-dom/client': 'preact/compat/client',
        'react/jsx-runtime': 'preact/jsx-runtime',
        'next/dynamic': shim('dynamic.tsx'),
        'next/image': shim('image.tsx'),
    },
    logOverride: { 'unsupported-directive': 'silent' },
})
const outputs = Object.entries(result.metafile.outputs)
const [entryPath, entry] = outputs.find(([, output]) => output.entryPoint === 'app/client/main.tsx')
const served = path => `/_app/${basename(path)}`
const eager = entry.imports.filter(item => item.kind === 'import-statement').map(item => served(item.path))

const attribute = (tag, name) => tag.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1]

async function lighten(file, interactive) {
    let html = await readFile(resolve(root, file), 'utf8')

    // Next.js scripts, their preloads and the serialized component tree.
    html = html.replace(/<script\b([^>]*)>([\s\S]*?)<\/script>/g, (tag, attributes, body) =>
        /\ssrc="\/_next\//.test(attributes) || body.includes('__next_f') || body.includes('requestAnimationFrame(function(){$RT')
            ? ''
            : tag
    )
    html = html.replace(/<link\b[^>]*rel="preload"[^>]*>/g, tag => (attribute(tag, 'as') === 'script' ? '' : tag))
    // GitHub Pages picks the content type from the extension. Without one the link
    // preview is sent as a plain binary file, which some apps refuse to show.
    html = html.replaceAll('/opengraph-image?', '/opengraph-image.png?')

    // The avatar is worth preloading; the small icon beside a link is not.
    html = html.replace(/<link\b[^>]*rel="preload"[^>]*href="\/icons\/[^>]*>/g, '')

    // Each monochrome icon becomes one CSS variable, shared by the HTML and the bundle.
    const icons = new Set()
    html = html.replace(/url\((?:&quot;|&#x27;)?\/icons\/([\w-]+)\.svg(?:&quot;|&#x27;)?\)/g, (_, name) => {
        icons.add(name)
        return `var(--icon-${name})`
    })
    const variables = await Promise.all(
        [...icons].map(async name => {
            const svg = (await readFile(local(`/icons/${name}.svg`), 'utf8')).replace(/>\s+</g, '><').trim()
            const encoded = svg.replace(/[%#<>"\n\r]/g, c => encodeURIComponent(c))
            return `--icon-${name}:url("data:image/svg+xml,${encoded}")`
        })
    )

    const sheets = []
    html = html.replace(/<link\b[^>]*rel="stylesheet"[^>]*>/g, tag => {
        sheets.push(attribute(tag, 'href'))
        return ''
    })
    const css = (await Promise.all(sheets.map(sheet => readFile(local(sheet), 'utf8')))).join('')
    if (!css || /url\((?!["']?data:)/.test(css) || css.includes('</style'))
        throw new Error(`${file}: the stylesheet cannot be inlined as it is`)
    const style = `<style>${css}</style>`
    // Icons go after the content: ahead of it, they push the text out of the first
    // chunk the browser receives, and first paint waits for the next one.
    const iconStyle = variables.length ? `<style>:root{${variables.join(';')}}</style>` : ''

    const scripts = interactive
        ? eager.map(path => `<link rel="modulepreload" href="${path}">`).join('') +
          `<script type="module" src="${served(entryPath)}"></script>` +
          // Browsers that support it fetch one of this site's own projects while its link is hovered.
          `<script type="speculationrules">${JSON.stringify({
              prefetch: [{ where: { href_matches: '/*' }, eagerness: 'moderate' }],
          })}</script>`
        : ''
    // Function replacement: the CSS may contain `$` sequences.
    html = html.replace('</head>', () => `${style}${scripts}</head>`)
    html = html.replace('</body>', () => `${iconStyle}</body>`)
    if (html.includes('/_next/')) throw new Error(`${file} still refers to /_next/`)
    await writeFile(resolve(root, file), html)
}

const page = await readFile(resolve(root, 'index.html'), 'utf8')
for (const id of ['links-root', 'theme-root'])
    if (!page.includes(`id="${id}"`)) throw new Error(`index.html has no #${id} to hydrate`)
await lighten('index.html', true)
await lighten('404.html', true)
await rename(resolve(root, 'opengraph-image'), resolve(root, 'opengraph-image.png'))
if (!(await readFile(resolve(root, 'index.html'), 'utf8')).includes('/opengraph-image.png?')) throw new Error('index.html has no link-preview image')

// Generated a moment ago by `next build`, and no longer referenced by either page;
// plus Finder's folder settings, which `next build` copies along with public/.
for (const name of await readdir(root, { recursive: true }))
    if (
        name === '_next' ||
        name === 'index.txt' ||
        name.startsWith('__next.') ||
        name.startsWith('_not-found') ||
        basename(name) === '.DS_Store'
    )
        await rm(resolve(root, name), { recursive: true, force: true })
