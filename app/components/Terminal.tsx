'use client'
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react'
import { categories, profile, links, projects } from '../data/profile'
import { asciiMoon, daysUntilPhase, moonIllumination, moonPhase, moonPhaseName } from './moon'
import { splitSteps, suggest, wrapWords } from './shell'
import Snake from './Snake'
import { refreshStats } from '../lib/profileStats'

// A minimal in-browser terminal with a real command pipeline. It can't run
// host-OS commands (static site, no backend, browser sandbox), but every command
// does something real the browser allows: read the actual machine
// (`neofetch`/`uname`), live GitHub API data (`repos`), real SHA crypto (`hash`),
// a hand-written expression parser (`calc`, no eval), base64, UUIDs, and genuine
// Unix-style pipes — e.g. `ls social | grep git | wc -l`. The only non-trivial
// dependency is `python`, which lazy-loads Pyodide (CPython/WASM) from a CDN on
// first use, so it costs nothing on page load.

type Tone = 'out' | 'cmd' | 'err' | 'dim' | 'accent'
// A part is plain text, or a [label, command] pair that runs when clicked. `text`
// always holds the whole line, so pipes see the same thing.
type Part = string | [label: string, command: string] | { logo: string }
type Line = { text: string; tone?: Tone; prompt?: string; parts?: Part[] }
const withParts = (parts: Part[], tone?: Tone): Line => ({
    text: parts.map(p => (typeof p === 'string' ? p : 'logo' in p ? p.logo : p[0])).join(''),
    parts,
    tone,
})

// A command reads argv + piped stdin and returns text (one stage's stdout),
// pre-styled lines, or nothing. May be async (network / crypto).
type CmdOut = string | Line[] | void
// `piped` is true when the output goes to another command or a file.
type CmdFn = (args: string[], stdin: string, piped: boolean) => CmdOut | Promise<CmdOut>

// ---- virtual filesystem -------------------------------------------------
type Dir = { [name: string]: Node }
type Node = string | Dir
const isDir = (n: Node | undefined): n is Dir => typeof n === 'object' && n !== null

// Everything `open` can launch: profile links first, then projects.
const launchable = [...links, ...projects]

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '')

function buildFS(): Dir {
    const social: Dir = {}
    for (const l of links) {
        const dest = l.href
            ? l.href
            : l.handle
            ? `@${l.handle}  (handle — copy with: open ${slug(l.label)})`
            : l.qrcode
            ? '(WeChat QR code — shown on the page)'
            : '(none)'
        social[`${slug(l.label)}.link`] = `${l.label}\n${dest}\n`
    }
    const work: Dir = {}
    for (const p of projects)
        work[`${slug(p.label)}.link`] = `${p.label}\n${p.meta ?? ''}\n${p.href ?? p.status ?? ''}\n`
    // Derive contact details from the link data so this never drifts.
    const contactRows = ['Email', 'LinkedIn', 'Discord'].flatMap(label => {
        const link = links.find(l => l.label === label)
        const value = link?.href?.replace(/^mailto:/, '') ?? link?.handle
        return value ? [`${label.toLowerCase().padEnd(10)}${value}`] : []
    })
    return {
        'about.txt': `${profile.name}\n${'='.repeat(profile.name.length)}\n${profile.tagline}\n`,
        'contact.txt': `${
            contactRows.length ? `${contactRows.join('\n')}\n\n` : ''
        }More links live in ./social — try: ls social\n`,
        'readme.md': `# ${profile.name}\n\nWelcome to the terminal. Type \`help\` for commands,\n\`ls\` to look around, or \`neofetch\` for system info.\n`,
        projects: work,
        social,
    }
}

// ---- path helpers -------------------------------------------------------
function resolvePath(cwd: string[], target: string): string[] {
    let segs: string[]
    let rest = target
    if (target === '~' || target.startsWith('~/')) {
        segs = []
        rest = target.slice(1)
    } else if (target.startsWith('/')) {
        segs = []
    } else {
        segs = [...cwd]
    }
    for (const p of rest.split('/')) {
        if (!p || p === '.') continue
        if (p === '..') {
            if (segs.length) segs.pop()
            continue
        }
        segs.push(p)
    }
    return segs
}

function childKey(dir: Dir, name: string): string | undefined {
    if (name in dir) return name
    const lower = name.toLowerCase()
    return Object.keys(dir).find(k => k.toLowerCase() === lower)
}

function walk(root: Dir, segs: string[]): { node: Node; path: string[] } | null {
    let node: Node = root
    const path: string[] = []
    for (const s of segs) {
        if (!isDir(node)) return null
        const k = childKey(node, s)
        if (k === undefined) return null
        node = node[k]
        path.push(k)
    }
    return { node, path }
}

// Resolve a target down to its parent directory + final name, for create/remove
// operations on the (in-session, mutable) filesystem.
function resolveParent(
    root: Dir,
    cwd: string[],
    target: string
): { parent: Dir; name: string; existingKey?: string } | null {
    const segs = resolvePath(cwd, target)
    const name = segs.pop()
    if (!name) return null
    const parent = walk(root, segs)?.node
    if (!parent || !isDir(parent)) return null
    return { parent, name, existingKey: childKey(parent, name) }
}

// Write (or append) a string to a file, creating it if needed. Returns an error
// string, or null on success.
function writeFile(root: Dir, cwd: string[], target: string, content: string, append: boolean): string | null {
    const r = resolveParent(root, cwd, target)
    if (!r) return `${target}: no such directory`
    const key = r.existingKey ?? r.name
    if (isDir(r.parent[key])) return `${target}: is a directory`
    const prev = append && typeof r.parent[key] === 'string' ? (r.parent[key] as string) : ''
    r.parent[key] = prev + content
    return null
}

// Split a trailing `> file` / `>> file` redirection off a command (quote-aware).
function parseRedirect(cmd: string): { body: string; target: string | null; append: boolean } {
    let quote: string | null = null
    for (let i = 0; i < cmd.length; i++) {
        const c = cmd[i]
        if (quote) {
            if (c === quote) quote = null
            continue
        }
        if (c === '"' || c === "'") {
            quote = c
            continue
        }
        if (c === '>') {
            const append = cmd[i + 1] === '>'
            const body = cmd.slice(0, i).trim()
            const target = cmd.slice(i + (append ? 2 : 1)).trim()
            return { body, target: target || '', append }
        }
    }
    return { body: cmd, target: null, append: false }
}

function formatCwd(cwd: string[]): string {
    return cwd.length ? `~/${cwd.join('/')}` : '~'
}

function formatPrompt(cwd: string[]): string {
    return `teo@aboutme:${formatCwd(cwd)}$`
}

function sortedEntries(dir: Dir): string[] {
    return Object.keys(dir).sort((a, b) => {
        const da = isDir(dir[a])
        const db = isDir(dir[b])
        if (da !== db) return da ? -1 : 1
        return a.localeCompare(b)
    })
}

function treeLines(dir: Dir, prefix = ''): string[] {
    const names = sortedEntries(dir)
    const out: string[] = []
    names.forEach((name, i) => {
        const last = i === names.length - 1
        const node = dir[name]
        out.push(`${prefix}${last ? '└── ' : '├── '}${name}${isDir(node) ? '/' : ''}`)
        if (isDir(node)) out.push(...treeLines(node, `${prefix}${last ? '    ' : '│   '}`))
    })
    return out
}

// ---- real machine introspection (the "real OS" bits) --------------------
function detectOS(): string {
    const uaData = (navigator as any).userAgentData
    if (uaData?.platform) return uaData.platform
    const ua = navigator.userAgent
    if (/Mac/i.test(ua)) return 'macOS'
    if (/Windows/i.test(ua)) return 'Windows'
    if (/Android/i.test(ua)) return 'Android'
    if (/iPhone|iPad|iPod/i.test(ua)) return 'iOS'
    if (/Linux/i.test(ua)) return 'Linux'
    return navigator.platform || 'unknown'
}

function detectBrowser(): string {
    const ua = navigator.userAgent
    if (/Edg\//.test(ua)) return 'Edge'
    if (/OPR\//.test(ua)) return 'Opera'
    if (/Chrome\//.test(ua) && !/Chromium/.test(ua)) return 'Chrome'
    if (/Firefox\//.test(ua)) return 'Firefox'
    if (/Safari\//.test(ua)) return 'Safari'
    return 'browser'
}

function currentTheme(): string {
    return document.documentElement.classList.contains('dark') ? 'dark' : 'light'
}

function applyTheme(theme: string) {
    const c = document.documentElement.classList
    c.toggle('dark', theme === 'dark')
    c.remove('pride') // drop any legacy pride class
    try {
        localStorage.setItem('theme', theme)
    } catch {}
}

const ASCII = [
    '  _____ _____ ___',
    ' |_   _| ____/ _ \\',
    '   | | |  _|| | | |',
    '   | | | |__| |_| |',
    '   |_| |_____\\___/',
]

function neofetchLines(): Line[] {
    const wide = window.innerWidth >= 640
    const secs = Math.floor(performance.now() / 1000)
    const mins = Math.floor(secs / 60)
    const uptime = mins > 0 ? `${mins}m ${secs % 60}s` : `${secs}s`
    const mem = (navigator as any).deviceMemory
    const info: Array<[string, string]> = [
        ['OS', detectOS()],
        ['Host', `${detectBrowser()} (browser)`],
        ['Kernel', navigator.platform || 'n/a'],
        ['Shell', 'teosh 1.0.0'],
        ['Uptime', uptime],
        ['Resolution', `${window.screen.width}x${window.screen.height} @${window.devicePixelRatio || 1}x`],
        ['Theme', currentTheme()],
        ['CPU', `${navigator.hardwareConcurrency || '?'} cores`],
        ['Memory', mem ? `${mem} GB` : 'n/a'],
        ['Locale', navigator.language || 'n/a'],
        ['Timezone', Intl.DateTimeFormat().resolvedOptions().timeZone || 'n/a'],
        ['Network', navigator.onLine ? 'online' : 'offline'],
    ]
    if (wide) {
        // Logo on the left, details on the right, like the real one.
        const rows: Part[] = ['teo@aboutme', '-----------', ...info.map(([k, v]) => `${(k + ':').padEnd(12)}${v}`)]
        return rows.map((row, i) => {
            const logo = (ASCII[i] ?? '').padEnd(22)
            return { text: `${logo}${row}`, parts: [{ logo }, row] }
        })
    }
    const lines: Line[] = ASCII.map(text => ({ text, tone: 'accent' }))
    lines.push({ text: '', tone: 'out' })
    lines.push({ text: 'teo@aboutme', tone: 'accent' })
    lines.push({ text: '-----------', tone: 'dim' })
    for (const [k, v] of info) lines.push({ text: `${(k + ':').padEnd(12)}${v}`, tone: 'out' })
    return lines
}

// ---- command helpers ----------------------------------------------------
// Quote-aware splitter so `echo "a | b"` doesn't split on the pipe inside quotes.
function splitPipes(s: string): string[] {
    const out: string[] = []
    let cur = ''
    let quote: string | null = null
    for (const c of s) {
        if (quote) {
            cur += c
            if (c === quote) quote = null
            continue
        }
        if (c === '"' || c === "'") {
            quote = c
            cur += c
            continue
        }
        if (c === '|') {
            out.push(cur)
            cur = ''
            continue
        }
        cur += c
    }
    out.push(cur)
    return out
}

// Tokenizer that honours single/double quotes (so multi-word args survive).
function tokenize(s: string): string[] {
    const out: string[] = []
    let cur = ''
    let quote: string | null = null
    let had = false
    for (const c of s) {
        if (quote) {
            if (c === quote) quote = null
            else cur += c
            continue
        }
        if (c === '"' || c === "'") {
            quote = c
            had = true
            continue
        }
        if (/\s/.test(c)) {
            if (cur !== '' || had) out.push(cur)
            cur = ''
            had = false
            continue
        }
        cur += c
        had = true
    }
    if (cur !== '' || had) out.push(cur)
    return out
}

// Hand-written recursive-descent arithmetic parser — no eval, no Function.
// Grammar: expr = term (('+'|'-') term)*; term = factor (('*'|'/'|'%') factor)*;
//          factor = ('+'|'-') factor | base ('^' factor)?; base = '(' expr ')' | number
function calcEval(input: string): number {
    const s = input.replace(/\s+/g, '')
    let i = 0
    const peek = () => s[i]
    const expr = (): number => {
        let v = term()
        while (peek() === '+' || peek() === '-') {
            const op = s[i++]
            v = op === '+' ? v + term() : v - term()
        }
        return v
    }
    const term = (): number => {
        let v = factor()
        while (peek() === '*' || peek() === '/' || peek() === '%') {
            const op = s[i++]
            const r = factor()
            v = op === '*' ? v * r : op === '/' ? v / r : v % r
        }
        return v
    }
    const factor = (): number => {
        if (peek() === '+') {
            i++
            return factor()
        }
        if (peek() === '-') {
            i++
            return -factor()
        }
        let v = base()
        if (peek() === '^') {
            i++
            v = Math.pow(v, factor())
        }
        return v
    }
    const base = (): number => {
        if (peek() === '(') {
            i++
            const v = expr()
            if (peek() !== ')') throw new Error('expected )')
            i++
            return v
        }
        const start = i
        while (i < s.length && /[0-9.]/.test(s[i])) i++
        if (i === start) throw new Error(`unexpected '${s[i] ?? 'end of input'}'`)
        const n = parseFloat(s.slice(start, i))
        if (isNaN(n)) throw new Error('invalid number')
        return n
    }
    const result = expr()
    if (i < s.length) throw new Error(`unexpected '${s[i]}'`)
    return result
}

function fmtNum(n: number): string {
    if (!isFinite(n)) return String(n)
    return Number.isInteger(n) ? String(n) : String(parseFloat(n.toPrecision(12)))
}

// Unicode-safe base64 (btoa only handles latin1).
const b64encode = (str: string) => {
    const bytes = new TextEncoder().encode(str)
    let bin = ''
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i])
    return btoa(bin)
}
const b64decode = (b64: string) => new TextDecoder().decode(Uint8Array.from(atob(b64), c => c.charCodeAt(0)))

// crypto.randomUUID is unavailable on older Safari and outside secure contexts;
// fall back to getRandomValues, then Math.random as a last resort.
function uuidv4(): string {
    const c = typeof crypto !== 'undefined' ? crypto : undefined
    if (c?.randomUUID) return c.randomUUID()
    const b = new Uint8Array(16)
    if (c?.getRandomValues) c.getRandomValues(b)
    else for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256)
    b[6] = (b[6] & 0x0f) | 0x40
    b[8] = (b[8] & 0x3f) | 0x80
    const h = Array.from(b, x => x.toString(16).padStart(2, '0'))
    return `${h.slice(0, 4).join('')}-${h.slice(4, 6).join('')}-${h.slice(6, 8).join('')}-${h.slice(8, 10).join('')}-${h
        .slice(10, 16)
        .join('')}`
}

async function digestHex(algo: string, text: string): Promise<string> {
    const buf = await crypto.subtle.digest(algo, new TextEncoder().encode(text))
    return Array.from(new Uint8Array(buf))
        .map(b => b.toString(16).padStart(2, '0'))
        .join('')
}

// ---- Python (lazy-loaded Pyodide) ---------------------------------------
// Real CPython compiled to WebAssembly, fetched from the CDN only the first time
// `python` runs — so it costs nothing on page load. The promise is cached so the
// ~few-second download happens at most once per session.
const PYODIDE_VERSION = '0.26.4'
const PYODIDE_BASE = `https://cdn.jsdelivr.net/pyodide/v${PYODIDE_VERSION}/full/`
let pyodidePromise: Promise<any> | null = null

function loadPyodideRuntime(): Promise<any> {
    if (pyodidePromise) return pyodidePromise
    pyodidePromise = new Promise((resolve, reject) => {
        const w = window as any
        const rejectAndReset = (error: unknown) => {
            pyodidePromise = null // allow a retry on the next invocation
            reject(error)
        }
        const boot = () => w.loadPyodide({ indexURL: PYODIDE_BASE }).then(resolve, rejectAndReset)
        if (w.loadPyodide) return boot()
        const script = document.createElement('script')
        script.src = `${PYODIDE_BASE}pyodide.js`
        script.onload = boot
        script.onerror = () => rejectAndReset(new Error('failed to load the Python runtime'))
        document.head.appendChild(script)
    })
    return pyodidePromise
}

const pyodideReady = () => pyodidePromise !== null

// Pyodide tracebacks include its own internal frames (the eval_code_async / zip
// machinery). Keep the header, the user's own `<exec>` frames, and the final
// error so the message reads like a normal Python traceback.
function cleanTraceback(msg: string): string[] {
    const all = msg.replace(/\n$/, '').split('\n')
    const firstUser = all.findIndex(l => l.includes('"<exec>"'))
    if (firstUser === -1) return [all[all.length - 1] ?? 'python: error']
    return [all[0], ...all.slice(firstUser)]
}

async function runPython(code: string): Promise<Line[]> {
    let py: any
    try {
        py = await loadPyodideRuntime()
    } catch {
        return [{ text: 'python: could not load the runtime (offline?)', tone: 'err' }]
    }
    // `batched` is invoked once per flushed line, without the trailing newline.
    const buf: string[] = []
    py.setStdout({ batched: (s: string) => buf.push(s) })
    py.setStderr({ batched: (s: string) => buf.push(s) })
    let result: any
    try {
        result = await py.runPythonAsync(code)
    } catch (e: any) {
        return cleanTraceback(String(e?.message ?? e)).map(text => ({ text, tone: 'err' as Tone }))
    }
    const lines: Line[] = []
    const printed = buf.join('\n')
    if (printed) for (const t of printed.split('\n')) lines.push({ text: t })
    // Echo the value of a bare expression (REPL-style), but not None/statements.
    if (result !== undefined && result !== null) lines.push({ text: String(result) })
    if (typeof result?.destroy === 'function') result.destroy()
    return lines
}

function cowsay(text: string): string {
    const lines = wrapWords(text.trim() || 'moo', 36)
    const width = Math.max(...lines.map(l => l.length))
    const edge = (i: number) => (lines.length === 1 ? '<>' : i === 0 ? '/\\' : i === lines.length - 1 ? '\\/' : '||')
    return [
        ` ${'_'.repeat(width + 2)}`,
        ...lines.map((l, i) => `${edge(i)[0]} ${l.padEnd(width)} ${edge(i)[1]}`),
        ` ${'-'.repeat(width + 2)}`,
        '        \\   ^__^',
        '         \\  (oo)\\_______',
        '            (__)\\       )\\/\\',
        '                ||----w |',
        '                ||     ||',
    ].join('\n')
}

// Levenshtein distance — powers the "did you mean?" suggestion.
function lev(a: string, b: string): number {
    const m = a.length
    const n = b.length
    const dp = Array.from({ length: m + 1 }, (_, i) => [i, ...Array(n).fill(0)])
    for (let j = 0; j <= n; j++) dp[0][j] = j
    for (let i = 1; i <= m; i++)
        for (let j = 1; j <= n; j++)
            dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    return dp[m][n]
}

const FORTUNES = [
    'Premature optimization is the root of all evil. — Knuth',
    'Talk is cheap. Show me the code. — Torvalds',
    'There are only two hard things in CS: cache invalidation and naming things.',
    'Weeks of coding can save you hours of planning.',
    'It works on my machine. ¯\\_(ツ)_/¯',
    'Make it work, make it right, make it fast.',
    'The best error message is the one that never shows up.',
    'Simplicity is prerequisite for reliability. — Dijkstra',
]

// First `-n N` / bare number, else default.
function headCount(args: string[], def = 10): number {
    const i = args.indexOf('-n')
    if (i >= 0 && args[i + 1] && /^\d+$/.test(args[i + 1])) return parseInt(args[i + 1], 10)
    const bare = args.find(a => /^-?\d+$/.test(a))?.replace('-', '')
    return bare ? parseInt(bare, 10) : def
}

const splitLines = (s: string) => (s === '' ? [] : s.replace(/\n$/, '').split('\n'))

function normalize(res: CmdOut): { lines: Line[]; text: string } {
    if (res == null) return { lines: [], text: '' }
    if (typeof res === 'string') return { lines: splitLines(res).map(text => ({ text } as Line)), text: res }
    return { lines: res, text: res.map(l => l.text).join('\n') }
}

function notFound(name: string, names: string[]): Line[] {
    const ranked = names.map(n => [n, lev(name.toLowerCase(), n)] as [string, number]).sort((a, b) => a[1] - b[1])[0]
    const lines: Line[] = [{ text: `command not found: ${name}`, tone: 'err' }]
    if (ranked && ranked[1] > 0 && ranked[1] <= 3) lines.push({ text: `did you mean \`${ranked[0]}\`?`, tone: 'dim' })
    else lines.push({ text: 'type `help` to see available commands.', tone: 'dim' })
    return lines
}

// Bare URLs in output become real links.
function renderText(text: string) {
    return text.split(/(https?:\/\/[^\s)]+)/).map((part, i) =>
        i % 2 ? (
            <a
                key={i}
                href={part}
                target="_blank"
                rel="noopener noreferrer"
                className="text-sky-300 underline decoration-sky-300/40 underline-offset-2 hover:decoration-sky-300"
            >
                {part}
            </a>
        ) : (
            part
        )
    )
}

// Shown on first open, and one tap away for anyone without a keyboard.
const WELCOME: Line[] = [
    { text: `Hi, I'm ${profile.name}. This is a real little shell.`, tone: 'accent' },
    { text: 'Tap a command below, or type `help`. Try `open chess`.', tone: 'dim' },
]
const QUICK_COMMANDS = ['help', 'projects', 'stats', 'snake', 'neofetch', 'moon', 'python', 'clear']

const HELP_GROUPS: Array<[string, string[]]> = [
    ['files', ['ls', 'cd', 'cat', 'pwd', 'tree', 'touch', 'mkdir', 'rm', 'nano']],
    ['system', ['neofetch', 'uname', 'whoami', 'date', 'theme']],
    ['profile', ['projects', 'links', 'open', 'stats']],
    ['network', ['repos', 'ip']],
    ['compute', ['calc', 'python', 'hash', 'base64', 'uuid', 'rand']],
    ['text', ['echo', 'grep', 'wc', 'head', 'tail', 'sort', 'uniq', 'rev']],
    ['fun', ['snake', 'moon', 'eclipse', 'cowsay', 'fortune']],
    ['shell', ['help', 'man', 'history', 'clear', 'exit']],
]

const MAN: Record<string, string> = {
    help: 'help — list commands grouped by category',
    clear: 'clear — clear the screen (or Ctrl+L)',
    ls: 'ls [-l] [path] — list directory contents',
    cd: 'cd [path] — change directory (no arg → home)',
    cat: 'cat <file>… — print files',
    pwd: 'pwd — print the working directory',
    tree: 'tree — print the filesystem as a tree',
    touch: 'touch <file> — create an empty file (in-session; resets on reload)',
    mkdir: 'mkdir <dir> — create a directory (in-session; resets on reload)',
    rm: 'rm [-r] <path> — remove a file (or directory with -r)',
    nano: 'nano <file> — edit a file (^S save · ^Enter run with python · esc exit). aliases: vim, edit',
    echo: 'echo [text] — print text. redirect with `echo hi > file` or `>>` to append',
    grep: 'grep [-i] <pattern> [file] — filter matching lines (regex; reads stdin)',
    wc: 'wc [-l|-w|-c] [file] — count lines / words / chars',
    head: 'head [-n N] [file] — first N lines (default 10)',
    tail: 'tail [-n N] [file] — last N lines (default 10)',
    sort: 'sort [-r] [-n] [file] — sort lines',
    uniq: 'uniq [file] — drop adjacent duplicate lines',
    rev: 'rev [file] — reverse each line',
    stats: 'stats [name] — live numbers from my profiles, e.g. stats leetcode',
    snake: 'snake — arrow keys, WASD or swipe',
    whoami: 'whoami — print the current user',
    date: 'date — print the current date and time',
    uname: 'uname [-a] — print real system information',
    neofetch: 'neofetch — real machine + browser info with a logo',
    theme: 'theme [light|dark|toggle] — read or switch the live site theme',
    links: 'links — list every profile link and its destination',
    projects: 'projects — list the things I have built',
    open: 'open <name> — open a project or profile link in a new tab, e.g. open katrain',
    moon: 'moon — tonight’s moon, computed from the date',
    eclipse: 'eclipse — look up',
    repos: 'repos — fetch live public repositories from the GitHub API',
    ip: 'ip — look up your public IP address',
    calc: 'calc <expr> — evaluate arithmetic (+ - * / % ^, parens). e.g. calc (2+3)*4^2',
    python: 'python [code] — run Python 3 (Pyodide/WASM). no args → interactive >>> REPL. alias: py',
    hash: 'hash [sha1|sha256|sha384|sha512] <text> — real cryptographic digest',
    base64: 'base64 [-d] <text> — base64 encode or decode (-d)',
    uuid: 'uuid [n] — generate n random v4 UUIDs',
    rand: 'rand [min] [max] — random integer in range',
    cowsay: 'cowsay <text> — the cow says it',
    fortune: 'fortune — a random programming aphorism',
    history: 'history — show command history, kept in this browser. !! repeats the last command; history -c clears',
    man: 'man <command> — show a one-line manual',
    exit: 'exit — close the terminal (aliases: close, quit, :q)',
}

const HISTORY_KEY = 'teosh:history'
function loadHistory(): string[] {
    try {
        const saved = JSON.parse(localStorage.getItem(HISTORY_KEY) ?? '[]')
        return Array.isArray(saved) ? saved.filter(h => typeof h === 'string') : []
    } catch {
        return []
    }
}
function saveHistory(entries: string[]) {
    try {
        localStorage.setItem(HISTORY_KEY, JSON.stringify(entries))
    } catch {}
}

// ---- the component ------------------------------------------------------
export default function Terminal({ open, onClose }: { open: boolean; onClose: () => void }) {
    const fs = useMemo(buildFS, [])
    const [lines, setLines] = useState<Line[]>(WELCOME)
    const [input, setInput] = useState('')
    const [cwd, setCwd] = useState<string[]>([])
    const [histIdx, setHistIdx] = useState(-1)
    // Interactive Python REPL: null = normal shell; otherwise we're inside `python`,
    // `buffer` holds the lines of an in-progress multi-line block.
    const [repl, setRepl] = useState<{ buffer: string[] } | null>(null)
    // nano-style editor: null = closed; otherwise editing `file` with starting `content`.
    const [editor, setEditor] = useState<{ file: string; content: string } | null>(null)
    const [playing, setPlaying] = useState(false)
    const [tall, setTall] = useState(false)
    const editorRef = useRef<HTMLTextAreaElement>(null)
    const scrollRef = useRef<HTMLDivElement>(null)
    const inputRef = useRef<HTMLInputElement>(null)
    const panelRef = useRef<HTMLDivElement>(null)
    const cwdRef = useRef<string[]>([])
    const historyRef = useRef<string[]>(loadHistory())
    const remember = (entry: string) => {
        // Repeating a command does not fill the history with copies.
        if (historyRef.current[historyRef.current.length - 1] !== entry)
            historyRef.current = [...historyRef.current, entry].slice(-200)
        saveHistory(historyRef.current)
    }
    // Serialize pipelines so output always lands in submission order, even when a
    // slow command (e.g. `repos`) is followed by a fast one.
    const runRef = useRef<Promise<void>>(Promise.resolve())
    const enqueue = useCallback((task: () => Promise<void>) => {
        runRef.current = runRef.current
            .catch(() => undefined)
            .then(task)
            .catch((e: any) => {
                setLines(l => [...l, { text: `terminal: ${e?.message ?? 'unexpected error'}`, tone: 'err' }])
            })
    }, [])

    const pathStr = formatCwd(cwd)
    const promptStr = formatPrompt(cwd)
    // The prompt shown on the live input line: shell prompt, or Python's >>> / ...
    const livePrompt = repl ? (repl.buffer.length ? '...' : '>>>') : promptStr

    const updateCwd = useCallback((path: string[]) => {
        cwdRef.current = path
        setCwd(path)
    }, [])

    // Keep the newest output and the input line in view.
    useEffect(() => {
        const el = scrollRef.current
        if (el) el.scrollTop = el.scrollHeight
    }, [lines, open, tall, playing])

    // The launcher sits at the foot of the page, so bring the panel into view once it has unfolded.
    useEffect(() => {
        if (!open) return
        const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
        const timer = window.setTimeout(
            () => panelRef.current?.scrollIntoView({ block: 'nearest', behavior: still ? 'auto' : 'smooth' }),
            still ? 0 : 310
        )
        return () => window.clearTimeout(timer)
    }, [open])

    // Focus the prompt when the panel opens, or the editor when it opens.
    useEffect(() => {
        if (!open) return
        if (playing) return // the game focuses its own board
        if (editor) editorRef.current?.focus()
        // On touch, focusing would raise the keyboard over the panel; wait for a tap instead.
        else if (window.matchMedia('(hover: hover)').matches) inputRef.current?.focus({ preventScroll: true })
    }, [open, editor, playing])

    // Command registry. Closures capture live state via refs (cwd, history) and the
    // memoized fs, so it only needs rebuilding when the filesystem changes — not on
    // every keystroke. Kept stable to avoid re-allocating ~40 closures per render.
    const registry: Record<string, CmdFn> = useMemo(() => {
        // Run a text filter over the named files, or over piped input when there are none.
        const withInput = (name: string, args: string[], stdin: string, filter: (text: string) => string): CmdOut => {
            const files = args.filter(a => !a.startsWith('-') && !/^\d+$/.test(a))
            if (!files.length) return filter(stdin)
            let text = ''
            for (const file of files) {
                const node = walk(fs, resolvePath(cwdRef.current, file))?.node
                if (node === undefined) return [{ text: `${name}: ${file}: no such file or directory`, tone: 'err' }]
                if (isDir(node)) return [{ text: `${name}: ${file}: is a directory`, tone: 'err' }]
                text += node
            }
            return filter(text)
        }
        const reg: Record<string, CmdFn> = {
            help: () => {
                const out: Line[] = [{ text: 'commands', tone: 'accent' }]
                for (const [group, cmds] of HELP_GROUPS)
                    out.push(withParts([`  ${group.padEnd(8)}`, ...cmds.flatMap((c): Part[] => [' ', [c, c]])]))
                out.push({ text: '' })
                out.push({
                    text: 'chain and pipe: ls social | grep git   ·   mkdir a && cd a   ·   echo hi > note.txt',
                    tone: 'dim',
                })
                out.push({
                    text: 'keys: tab completes   ·   → accepts the grey hint   ·   ↑/↓ history   ·   esc closes',
                    tone: 'dim',
                })
                return out
            },
            pwd: () => {
                const current = cwdRef.current
                return `/home/teo${current.length ? '/' + current.join('/') : ''}`
            },
            whoami: () => 'teo',
            date: () => new Date().toString(),
            echo: args => args.join(' '),
            uname: args =>
                args.includes('-a')
                    ? `teosh ${detectOS()} ${navigator.platform} ${detectBrowser()} aboutme`
                    : detectOS(),
            neofetch: () => neofetchLines(),
            screenfetch: () => neofetchLines(),
            ls: (args, _stdin, piped) => {
                const target = args.find(a => !a.startsWith('-'))
                const current = cwdRef.current
                const res = walk(fs, target ? resolvePath(current, target) : current)
                if (!res) return [{ text: `ls: ${target}: no such file or directory`, tone: 'err' }]
                if (!isDir(res.node)) return target ?? ''
                const dir = res.node
                const names = sortedEntries(dir)
                const shown = (name: string) => (isDir(dir[name]) ? `${name}/` : name)
                if (piped) return names.map(shown).join('\n')
                // Click a directory to go in, or a file to read it.
                const part = (name: string): Part => {
                    const path = `"${target ? `${target.replace(/\/+$/, '')}/` : ''}${name}"`
                    return [shown(name), isDir(dir[name]) ? `cd ${path} && ls` : `cat ${path}`]
                }
                if (args.some(a => /^-\w*l/.test(a)))
                    return names.map(name => {
                        const node = dir[name]
                        const size = isDir(node) ? Object.keys(node).length : new TextEncoder().encode(node).length
                        return withParts([`${isDir(node) ? 'dir ' : 'file'} ${String(size).padStart(6)}  `, part(name)])
                    })
                return names.length
                    ? [withParts(names.flatMap((n, i): Part[] => (i ? ['  ', part(n)] : [part(n)])))]
                    : ''
            },
            cd: args => {
                const target = args[0] ?? '~'
                const res = walk(fs, resolvePath(cwdRef.current, target))
                if (!res) return [{ text: `cd: ${target}: no such file or directory`, tone: 'err' }]
                if (!isDir(res.node)) return [{ text: `cd: ${target}: not a directory`, tone: 'err' }]
                updateCwd(res.path)
            },
            cat: (args, stdin) => {
                if (!args.length && !stdin) return [{ text: 'usage: cat <file>…', tone: 'err' }]
                return withInput('cat', args, stdin, text => text)
            },
            tree: () => {
                const current = cwdRef.current
                const node = walk(fs, current)?.node
                return [formatCwd(current), ...treeLines(isDir(node) ? node : fs)].join('\n')
            },
            // --- writable, in-session filesystem (resets on reload) ---
            touch: args => {
                if (!args[0]) return [{ text: 'usage: touch <file>', tone: 'err' }]
                const r = resolveParent(fs, cwdRef.current, args[0])
                if (!r) return [{ text: `touch: ${args[0]}: no such directory`, tone: 'err' }]
                const key = r.existingKey ?? r.name
                if (isDir(r.parent[key])) return [{ text: `touch: ${args[0]}: is a directory`, tone: 'err' }]
                if (r.existingKey === undefined) r.parent[key] = ''
            },
            mkdir: args => {
                if (!args[0]) return [{ text: 'usage: mkdir <dir>', tone: 'err' }]
                const r = resolveParent(fs, cwdRef.current, args[0])
                if (!r) return [{ text: `mkdir: ${args[0]}: no such directory`, tone: 'err' }]
                if (r.existingKey !== undefined) return [{ text: `mkdir: ${args[0]}: already exists`, tone: 'err' }]
                r.parent[r.name] = {}
            },
            rm: args => {
                const recursive = args.includes('-r') || args.includes('-rf')
                const target = args.find(a => !a.startsWith('-'))
                if (!target) return [{ text: 'usage: rm [-r] <path>', tone: 'err' }]
                if (!resolvePath(cwdRef.current, target).length)
                    return [{ text: 'rm: nice try. I live here.', tone: 'err' }]
                const r = resolveParent(fs, cwdRef.current, target)
                if (!r || r.existingKey === undefined)
                    return [{ text: `rm: ${target}: no such file or directory`, tone: 'err' }]
                if (isDir(r.parent[r.existingKey]) && !recursive)
                    return [{ text: `rm: ${target}: is a directory (use -r)`, tone: 'err' }]
                delete r.parent[r.existingKey]
            },
            theme: args => {
                if (!args[0]) return `theme: ${currentTheme()} (options: light, dark)`
                let t = args[0].toLowerCase()
                if (t === 'toggle') t = currentTheme() === 'dark' ? 'light' : 'dark'
                if (!['light', 'dark'].includes(t))
                    return [{ text: `theme: unknown theme '${args[0]}' (try light, dark)`, tone: 'err' }]
                applyTheme(t)
                return [{ text: `theme → ${t}`, tone: 'accent' }]
            },
            projects: () => {
                const w = Math.max(...projects.map(p => p.label.length))
                const out: Line[] = []
                // Same groups, in the same order, as the page.
                for (const category of categories) {
                    const group = projects.filter(p => p.category === category)
                    if (!group.length) continue
                    if (out.length) out.push({ text: '' })
                    out.push({ text: category.toLowerCase(), tone: 'accent' })
                    for (const p of group)
                        out.push(
                            withParts([
                                [p.label, `open ${slug(p.label)}`],
                                `${' '.repeat(w + 2 - p.label.length)}${p.meta ?? ''}${
                                    p.status ? ` (${p.status.toLowerCase()})` : ''
                                }`,
                            ])
                        )
                }
                out.push({ text: '' }, { text: 'open <name> to launch, e.g. open katrain', tone: 'dim' })
                return out
            },
            stats: async args => {
                const key = slug(args.join(' '))
                const wanted = launchable.filter(l => l.statsId && slug(l.label).includes(key))
                if (!wanted.length)
                    return [{ text: `stats: no numbers for '${args.join(' ')}' — try \`stats\``, tone: 'err' }]
                const results = await Promise.all(wanted.map(l => refreshStats(l.statsId!)))
                const w = Math.max(...wanted.map(l => l.label.length))
                const out = wanted.map((l, i) =>
                    withParts([
                        [l.label.padEnd(w + 2), `open ${slug(l.label)}`],
                        results[i].snapshot.stats.map(s => `${s.label} ${s.value}`).join(' · '),
                        results[i].status === 'current' ? '' : ' *',
                    ])
                )
                if (results.some(r => r.status !== 'current'))
                    out.push({ text: '* saved earlier; not available live', tone: 'dim' })
                return out
            },
            moon: () => {
                const phase = moonPhase(new Date())
                const full = Math.round(daysUntilPhase(phase, 0.5))
                return [
                    ...asciiMoon(phase).map((text): Line => ({ text, tone: 'accent' })),
                    { text: '' },
                    { text: `${moonPhaseName(phase)} · ${Math.round(moonIllumination(phase) * 100)}% lit` },
                    {
                        text:
                            full === 0 ? 'full moon today' : `next full moon in ${full} ${full === 1 ? 'day' : 'days'}`,
                        tone: 'dim',
                    },
                ]
            },
            eclipse: () => {
                if (window.matchMedia('(prefers-reduced-motion: reduce)').matches)
                    return [{ text: 'eclipse: clouded out (your system asks for reduced motion)', tone: 'dim' }]
                window.dispatchEvent(new Event('eclipse'))
                return [{ text: 'look up…', tone: 'accent' }]
            },
            links: () => {
                const w = Math.max(...links.map(l => l.label.length))
                const out: Line[] = [{ text: 'profile links', tone: 'accent' }]
                for (const l of links) {
                    const dest = l.href ?? (l.handle ? `@${l.handle}` : l.qrcode ? '(WeChat QR)' : '')
                    out.push({ text: `${l.label.padEnd(w + 2)}${dest}` })
                }
                out.push({ text: '' }, { text: 'open <name> to launch, e.g. open github', tone: 'dim' })
                return out
            },
            open: async args => {
                const target = args.join(' ').replace(/\.link$/, '')
                const key = slug(target)
                if (!key) return [{ text: 'usage: open <name> — see `projects` or `links`', tone: 'err' }]
                // Exact name first, then an unambiguous part of one: `open katrain`.
                const partial = launchable.filter(l => slug(l.label).includes(key))
                const link = launchable.find(l => slug(l.label) === key) ?? (partial.length === 1 ? partial[0] : null)
                if (!link && partial.length)
                    return [{ text: `open: which one? ${partial.map(l => slug(l.label)).join('  ')}`, tone: 'err' }]
                if (!link)
                    return [{ text: `open: nothing named '${target}' — try \`projects\` or \`links\``, tone: 'err' }]
                if (link.href) {
                    window.open(link.href, '_blank', 'noopener,noreferrer')
                    return [{ text: `opening ${link.label} → ${link.href}`, tone: 'accent' }]
                }
                if (link.handle) {
                    try {
                        if (!navigator.clipboard) throw new Error('Clipboard API unavailable')
                        await navigator.clipboard.writeText(link.handle)
                        return [{ text: `copied ${link.label} handle: ${link.handle}`, tone: 'accent' }]
                    } catch {
                        return [{ text: `open: could not copy ${link.label} handle: ${link.handle}`, tone: 'err' }]
                    }
                }
                if (link.status)
                    return [{ text: `${link.label}: ${link.status.toLowerCase()}, no public page yet`, tone: 'dim' }]
                return [{ text: `${link.label}: scan the QR code shown on the page`, tone: 'accent' }]
            },
            history: args => {
                if (args[0] === '-c') {
                    historyRef.current = []
                    saveHistory([])
                    return
                }
                return historyRef.current.map((h, i) => `${String(i + 1).padStart(3)}  ${h}`).join('\n')
            },
            man: args => {
                if (!args[0]) return [{ text: 'usage: man <command>', tone: 'err' }]
                const entry = MAN[args[0].toLowerCase()]
                return entry ?? [{ text: `man: no manual entry for ${args[0]}`, tone: 'err' }]
            },
            // --- text filters (read piped stdin) ---
            grep: (args, stdin) => {
                const flags = args.filter(a => a.startsWith('-'))
                const pos = args.filter(a => !a.startsWith('-'))
                const pattern = pos[0]
                if (pattern == null) return [{ text: 'usage: grep [-i] <pattern> [file]', tone: 'err' }]
                let content = stdin
                if (!content && pos[1]) {
                    const res = walk(fs, resolvePath(cwdRef.current, pos[1]))
                    if (!res || isDir(res.node)) return [{ text: `grep: ${pos[1]}: no such file`, tone: 'err' }]
                    content = res.node
                }
                const flag = flags.includes('-i') ? 'i' : ''
                let re: RegExp
                try {
                    re = new RegExp(pattern, flag)
                } catch {
                    re = new RegExp(pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), flag)
                }
                return splitLines(content)
                    .filter(l => re.test(l))
                    .join('\n')
            },
            wc: (args, stdin) =>
                withInput('wc', args, stdin, text => {
                    const nl = splitLines(text).length
                    const words = (text.match(/\S+/g) || []).length
                    if (args.includes('-l')) return String(nl)
                    if (args.includes('-w')) return String(words)
                    if (args.includes('-c')) return String(text.length)
                    return [nl, words, text.length].map(n => String(n).padStart(4)).join(' ')
                }),
            head: (args, stdin) =>
                withInput('head', args, stdin, text => splitLines(text).slice(0, headCount(args)).join('\n')),
            tail: (args, stdin) =>
                withInput('tail', args, stdin, text => {
                    const ls = splitLines(text)
                    return ls.slice(Math.max(0, ls.length - headCount(args))).join('\n')
                }),
            sort: (args, stdin) =>
                withInput('sort', args, stdin, text => {
                    const ls = splitLines(text)
                    const numeric = args.includes('-n')
                    ls.sort((a, b) => {
                        if (numeric) {
                            const na = parseFloat(a)
                            const nb = parseFloat(b)
                            // Fall back to string order when either side isn't a number,
                            // so non-numeric lines don't produce NaN (unstable) comparisons.
                            if (!isNaN(na) && !isNaN(nb)) return na - nb
                        }
                        return a.localeCompare(b)
                    })
                    if (args.includes('-r')) ls.reverse()
                    return ls.join('\n')
                }),
            uniq: (args, stdin) =>
                withInput('uniq', args, stdin, text =>
                    splitLines(text)
                        .filter((l, i, a) => i === 0 || l !== a[i - 1])
                        .join('\n')
                ),
            rev: (args, stdin) =>
                withInput('rev', args, stdin, text =>
                    splitLines(text)
                        .map(l => Array.from(l).reverse().join(''))
                        .join('\n')
                ),
            // --- compute / utilities ---
            calc: (args, stdin) => {
                const expr = (args.join(' ') || stdin).trim()
                if (!expr) return [{ text: 'usage: calc <expression>   e.g. calc (2+3)*4^2', tone: 'err' }]
                try {
                    return fmtNum(calcEval(expr))
                } catch (e: any) {
                    return [{ text: `calc: ${e?.message ?? 'parse error'}`, tone: 'err' }]
                }
            },
            base64: (args, stdin) => {
                const decode = args.includes('-d')
                const text = args.filter(a => a !== '-d').join(' ') || stdin
                if (!text) return [{ text: 'usage: base64 [-d] <text>', tone: 'err' }]
                try {
                    return decode ? b64decode(text.trim()) : b64encode(text)
                } catch {
                    return [{ text: 'base64: invalid input', tone: 'err' }]
                }
            },
            uuid: args => {
                const n = Math.min(Math.max(parseInt(args[0], 10) || 1, 1), 20)
                return Array.from({ length: n }, () => uuidv4()).join('\n')
            },
            rand: args => {
                const a = parseInt(args[0], 10)
                const b = parseInt(args[1], 10)
                let lo = 0
                let hi = 100
                if (!isNaN(a) && !isNaN(b)) [lo, hi] = [a, b]
                else if (!isNaN(a)) hi = a
                if (hi < lo) [lo, hi] = [hi, lo]
                return String(Math.floor(Math.random() * (hi - lo + 1)) + lo)
            },
            cowsay: (args, stdin) => cowsay(args.join(' ') || stdin),
            fortune: () => FORTUNES[Math.floor(Math.random() * FORTUNES.length)],
            sudo: () => [{ text: 'teo is not in the sudoers file. This incident will be reported.', tone: 'err' }],
            // --- async / network ---
            python: async (args, stdin) => {
                const ci = args.indexOf('-c')
                let code = (ci >= 0 ? args.slice(ci + 1).join(' ') : args.join(' ') || stdin).trim()
                // `python <file>`: if the sole argument names an existing file, run it.
                const noFlags = args.filter(a => !a.startsWith('-'))
                if (ci < 0 && noFlags.length === 1) {
                    const res = walk(fs, resolvePath(cwdRef.current, noFlags[0]))
                    if (res && typeof res.node === 'string') code = res.node
                }
                if (!code) return [{ text: 'usage: python <code|file>   e.g. python script.py', tone: 'err' }]
                // Surface the one-time download so a cold first run doesn't look frozen.
                if (!pyodideReady())
                    setLines(l => [
                        ...l,
                        { text: 'loading Python runtime (first run only, a few seconds)…', tone: 'dim' },
                    ])
                return runPython(code)
            },
            hash: async (args, stdin) => {
                const algos: Record<string, string> = {
                    sha1: 'SHA-1',
                    sha256: 'SHA-256',
                    sha384: 'SHA-384',
                    sha512: 'SHA-512',
                }
                const rest = [...args]
                let algo = 'sha256'
                if (rest[0] && algos[rest[0].toLowerCase()]) algo = (rest.shift() as string).toLowerCase()
                const text = rest.join(' ') || stdin
                if (!text) return [{ text: 'usage: hash [sha1|sha256|sha384|sha512] <text>', tone: 'err' }]
                if (typeof crypto === 'undefined' || !crypto.subtle)
                    return [
                        {
                            text: 'hash: Web Crypto unavailable (needs a secure context — https or localhost)',
                            tone: 'err',
                        },
                    ]
                return digestHex(algos[algo], text)
            },
            repos: async () => {
                try {
                    const r = await fetch('https://api.github.com/users/Sir-Teo/repos?per_page=100&sort=updated')
                    if (!r.ok) return [{ text: `repos: GitHub API returned HTTP ${r.status}`, tone: 'err' }]
                    const data: any[] = await r.json()
                    if (!Array.isArray(data) || !data.length) return 'no public repositories found'
                    const top = [...data].sort((a, b) => b.stargazers_count - a.stargazers_count).slice(0, 8)
                    const w = Math.max(...top.map(rp => rp.name.length))
                    const out: Line[] = [{ text: `Sir-Teo · ${data.length} public repos (top by ★)`, tone: 'accent' }]
                    for (const rp of top) {
                        const lang = rp.language ? ` [${rp.language}]` : ''
                        out.push({ text: `${rp.name.padEnd(w + 1)} ${('★' + rp.stargazers_count).padStart(5)}${lang}` })
                        if (rp.description) out.push({ text: `  ${rp.description}`, tone: 'dim' })
                    }
                    return out
                } catch {
                    return [{ text: 'repos: network error (offline?)', tone: 'err' }]
                }
            },
            ip: async () => {
                try {
                    const r = await fetch('https://api.ipify.org?format=json')
                    const d = await r.json()
                    return `public IP: ${d.ip}`
                } catch {
                    return [{ text: 'ip: lookup failed (offline?)', tone: 'err' }]
                }
            },
        }
        reg.github = reg.repos // `github` aliases `repos`
        reg.py = reg.python // `py` aliases `python`
        return reg
    }, [fs, updateCwd])

    const commandNames = useMemo(
        () => Array.from(new Set([...Object.keys(registry), 'clear', 'exit', 'nano', 'vim', 'edit', 'snake'])).sort(),
        [registry]
    )

    const runPipeline = async (stages: string[], redirected: boolean): Promise<Line[]> => {
        let stdin = ''
        let finalLines: Line[] = []
        for (let i = 0; i < stages.length; i++) {
            const tokens = tokenize(stages[i].trim())
            if (!tokens.length) return [{ text: 'syntax error near `|`', tone: 'err' }]
            const [name, ...args] = tokens
            const fn = registry[name.toLowerCase()]
            if (!fn && commandNames.includes(name.toLowerCase()))
                return [{ text: `${name}: cannot be piped or redirected`, tone: 'err' }]
            if (!fn) return notFound(name, commandNames)
            let res: CmdOut
            try {
                res = await fn(args, stdin, redirected || i < stages.length - 1)
            } catch (e: any) {
                return [{ text: `${name}: ${e?.message ?? 'error'}`, tone: 'err' }]
            }
            const norm = normalize(res)
            // Stop a pipeline early if a non-final stage errored.
            if (i < stages.length - 1 && norm.lines.some(l => l.tone === 'err')) return norm.lines
            stdin = norm.text
            finalLines = norm.lines
        }
        return finalLines
    }

    // --- nano-style editor -------------------------------------------------
    const openEditor = (file: string) => {
        const res = walk(fs, resolvePath(cwdRef.current, file))
        if (res && isDir(res.node)) {
            setLines(l => [...l, { text: `${file}: is a directory`, tone: 'err' }])
            return
        }
        const content = res && typeof res.node === 'string' ? res.node : ''
        setEditor({ file, content })
    }

    const saveEditor = (): boolean => {
        if (!editor || !editorRef.current) return false
        const err = writeFile(fs, cwdRef.current, editor.file, editorRef.current.value, false)
        if (err) {
            setLines(l => [...l, { text: `nano: ${err}`, tone: 'err' }])
            return false
        }
        return true
    }

    // Save and show a confirmation line (shared by the Save button and Ctrl+S).
    const saveEditorWithMsg = () => {
        const file = editor?.file
        if (saveEditor()) setLines(l => [...l, { text: `saved ${file}`, tone: 'dim' }])
    }

    const exitEditor = (save: boolean) => {
        const file = editor?.file
        const ok = save ? saveEditor() : true
        setEditor(null)
        if (save && ok && file) setLines(l => [...l, { text: `saved ${file}`, tone: 'dim' }])
    }

    // Save, leave the editor, and run the file through Python (Ctrl+Enter).
    const runEditorWithPython = () => {
        if (!editor || !editorRef.current) return
        const file = editor.file
        const code = editorRef.current.value
        if (!saveEditor()) return
        setEditor(null)
        setLines(l => [
            ...l,
            { text: `saved ${file}`, tone: 'dim' },
            { prompt: formatPrompt(cwdRef.current), text: `python ${file}`, tone: 'cmd' },
        ])
        if (!pyodideReady()) setLines(l => [...l, { text: 'loading Python runtime (first run only)…', tone: 'dim' }])
        enqueue(async () => {
            const out = await runPython(code)
            if (out.length) setLines(l => [...l, ...out])
        })
    }

    const onEditorKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
        const mod = e.ctrlKey || e.metaKey
        if (e.key === 'Enter' && mod) {
            e.preventDefault()
            runEditorWithPython()
        } else if (e.key === 's' && mod) {
            e.preventDefault()
            saveEditorWithMsg()
        } else if ((e.key === 'x' && e.ctrlKey) || e.key === 'Escape') {
            e.preventDefault()
            exitEditor(true)
        } else if (e.key === 'Tab') {
            e.preventDefault()
            const ta = e.currentTarget
            ta.setRangeText('    ', ta.selectionStart, ta.selectionEnd, 'end')
        }
    }

    // Enter the interactive Python REPL (kicked off by a bare `python`/`py`).
    const enterRepl = () => {
        setRepl({ buffer: [] })
        const banner: Line = { text: 'Python (Pyodide) — type exit() to leave', tone: 'accent' }
        if (!pyodideReady()) {
            setLines(l => [...l, { text: 'loading Python runtime (first run only)…', tone: 'dim' }, banner])
            loadPyodideRuntime().catch(() => {})
        } else {
            setLines(l => [...l, banner])
        }
    }

    // Handle one line typed at the >>> / ... prompt.
    const runReplLine = (raw: string) => {
        const buffer = repl?.buffer ?? []
        const echo: Line = { prompt: buffer.length ? '...' : '>>>', text: raw, tone: 'cmd' }
        const trimmed = raw.trim()
        if (trimmed) remember(raw)
        setHistIdx(-1)
        // Leave the REPL (only when not mid-block).
        if (buffer.length === 0 && ['exit()', 'quit()', 'exit', 'quit'].includes(trimmed)) {
            setLines(l => [...l, echo, { text: 'leaving Python', tone: 'dim' }])
            setRepl(null)
            return
        }
        const nextBuf = [...buffer, raw]
        // A line ending in `:` opens a block; once in a block, keep collecting until
        // a blank line — mirroring CPython's own REPL continuation behaviour.
        const inBlock = nextBuf.length > 1 || /:\s*$/.test(nextBuf[0])
        setLines(l => [...l, echo])
        if (inBlock && trimmed !== '') {
            setRepl({ buffer: nextBuf })
            return
        }
        setRepl({ buffer: [] })
        const code = nextBuf.join('\n')
        if (!code.trim()) return
        enqueue(async () => {
            const out = await runPython(code)
            if (out.length) setLines(l => [...l, ...out])
        })
    }

    // Commands that take over the screen rather than print. Returns whether it was one.
    const runInteractive = (command: string): boolean => {
        const tokens = tokenize(command)
        const first = (tokens[0] ?? '').toLowerCase()
        if (first === 'clear') setLines([])
        else if (['exit', 'close', 'quit', ':q'].includes(first)) {
            setLines(l => [...l, { text: 'closing…', tone: 'dim' }])
            onClose()
        } else if (first === 'snake') setPlaying(true)
        // Bare `python`/`py` (no code) starts the interactive REPL.
        else if ((first === 'python' || first === 'py') && tokens.length === 1) enterRepl()
        else if (['nano', 'vim', 'edit'].includes(first)) {
            if (tokens[1]) openEditor(tokens[1])
            else setLines(l => [...l, { text: `usage: ${first} <file>`, tone: 'err' }])
        } else return false
        return true
    }

    // Run one pipeline, with its redirect. Returns whether it succeeded, for && and ||.
    const runCommand = async (command: string): Promise<boolean> => {
        const print = (out: Line[]) => out.length && setLines(l => [...l, ...out])
        const fail = (text: string) => {
            print([{ text, tone: 'err' }])
            return false
        }
        const { body, target, append } = parseRedirect(command)
        const stages = splitPipes(body)
        if (target === null) {
            if (stages.length === 1 && runInteractive(body)) return true
            const out = await runPipeline(stages, false)
            print(out)
            return !out.some(l => l.tone === 'err')
        }
        const files = tokenize(target)
        if (!files.length) return fail('syntax error near unexpected token `newline`')
        if (files.length > 1) return fail(`ambiguous redirect: ${target}`)
        const out = await runPipeline(stages, true)
        // On error, surface it and don't write; otherwise send the output to the file.
        if (out.some(l => l.tone === 'err')) {
            print(out)
            return false
        }
        const content = out.map(l => l.text).join('\n')
        const err = writeFile(fs, cwdRef.current, files[0], content ? content + '\n' : '', append)
        return err ? fail(`teosh: ${err}`) : true
    }

    const run = (raw: string) => {
        if (repl) return runReplLine(raw)
        const last = historyRef.current[historyRef.current.length - 1] ?? ''
        const cmd = raw.trim().replace(/^!!/, () => last)
        setHistIdx(-1)
        setLines(l => [...l, { prompt: formatPrompt(cwdRef.current), text: cmd, tone: 'cmd' }])
        if (!cmd) return
        remember(cmd)
        const steps = splitSteps(cmd)
        if (steps.some(s => !s.command)) {
            setLines(l => [...l, { text: 'syntax error: a command is missing', tone: 'err' }])
            return
        }
        // On its own, `clear` or `exit` should not wait behind a slow command.
        if (steps.length === 1 && ['clear', 'exit'].includes(cmd) && runInteractive(cmd)) return
        enqueue(async () => {
            let ok = true
            for (const { command, after } of steps) {
                if ((after === '&&' && !ok) || (after === '||' && ok)) continue
                ok = await runCommand(command)
            }
        })
    }

    const complete = () => {
        const tokens = input.split(/(\s+)/) // keep whitespace tokens
        const last = tokens[tokens.length - 1]
        if (!last) return
        const afterPipe = input.split('|').pop() ?? input
        const isCmdPos = afterPipe.trimStart() === last
        const command = afterPipe.trim().split(/\s+/)[0]
        let pool: string[]
        if (isCmdPos || command === 'man') {
            pool = commandNames
        } else if (command === 'open') {
            pool = launchable.map(l => slug(l.label))
        } else {
            // A trailing slash means "list this directory's contents" — the partial
            // is empty, so don't let resolvePath collapse the slash away.
            const endsWithSlash = last.endsWith('/')
            const segs = resolvePath(cwdRef.current, last)
            const partial = endsWithSlash ? '' : segs.pop() ?? ''
            const dir = walk(fs, segs)?.node
            const prefix = last.slice(0, last.length - partial.length)
            pool = isDir(dir) ? Object.keys(dir).map(k => `${prefix}${k}${isDir(dir[k]) ? '/' : ''}`) : []
        }
        const matches = pool.filter(c => c.toLowerCase().startsWith(last.toLowerCase()))
        if (matches.length === 1) {
            tokens[tokens.length - 1] = matches[0]
            setInput(tokens.join(''))
        } else if (matches.length > 1) {
            // Fill in as much as the matches share, then list them.
            let shared = matches[0]
            for (const m of matches)
                while (!m.toLowerCase().startsWith(shared.toLowerCase())) shared = shared.slice(0, -1)
            if (shared.length > last.length) {
                tokens[tokens.length - 1] = shared
                setInput(tokens.join(''))
                return
            }
            setLines(l => [
                ...l,
                { prompt: promptStr, text: input, tone: 'cmd' },
                { text: matches.join('  '), tone: 'dim' },
            ])
        }
    }

    const hint = repl ? '' : suggest(input, historyRef.current, commandNames)

    const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
        if (e.key === 'Enter') {
            run(input)
            setInput('')
        } else if (
            (e.key === 'ArrowRight' || e.key === 'End') &&
            hint &&
            e.currentTarget.selectionStart === input.length
        ) {
            e.preventDefault()
            setInput(input + hint)
        } else if (e.key === 'u' && e.ctrlKey) {
            e.preventDefault()
            setInput('')
        } else if (e.key === 'ArrowUp') {
            e.preventDefault()
            const entries = historyRef.current
            if (!entries.length) return
            const idx = histIdx < 0 ? entries.length - 1 : Math.max(0, histIdx - 1)
            setHistIdx(idx)
            setInput(entries[idx])
        } else if (e.key === 'ArrowDown') {
            e.preventDefault()
            if (histIdx < 0) return
            const entries = historyRef.current
            const idx = histIdx + 1
            if (idx >= entries.length) {
                setHistIdx(-1)
                setInput('')
            } else {
                setHistIdx(idx)
                setInput(entries[idx])
            }
        } else if (e.key === 'Tab') {
            e.preventDefault()
            if (repl) setInput(input + '    ') // indent inside the Python REPL
            else complete()
        } else if (e.key === 'Escape') {
            e.preventDefault()
            onClose()
        } else if (e.key === 'l' && e.ctrlKey) {
            e.preventDefault()
            setLines([])
        } else if (e.key === 'c' && e.ctrlKey) {
            e.preventDefault()
            setLines(l => [...l, { prompt: livePrompt, text: `${input}^C`, tone: 'cmd' }])
            if (repl) setRepl({ buffer: [] }) // abandon the in-progress block
            setInput('')
        }
    }

    // Run a clicked command. Keep typing where a mouse is used, but do not raise a phone's keyboard.
    const tap = (event: MouseEvent, command: string) => {
        event.stopPropagation()
        run(command)
        if (window.matchMedia('(hover: hover)').matches) inputRef.current?.focus({ preventScroll: true })
    }
    const renderPart = (part: Part, i: number) =>
        typeof part === 'string' ? (
            <span key={i}>{renderText(part)}</span>
        ) : 'logo' in part ? (
            <span key={i} className="text-emerald-400">
                {part.logo}
            </span>
        ) : (
            <button key={i} type="button" className="terminal-run" onClick={e => tap(e, part[1])}>
                {part[0]}
            </button>
        )

    const toneClass: Record<Tone, string> = {
        out: 'text-slate-200',
        cmd: 'text-slate-100',
        err: 'text-rose-400',
        dim: 'text-slate-400',
        accent: 'text-emerald-400',
    }

    // Kept mounted and animated via the grid-rows 0fr→1fr trick so the open/close
    // transition actually runs (returning null would make `transition-all` dead).
    return (
        <div
            ref={panelRef}
            aria-hidden={!open}
            inert={!open}
            className={`grid transition-all duration-300 ease-out motion-reduce:transition-none ${
                open ? 'mt-3 scroll-mb-4 grid-rows-[1fr] opacity-100' : 'pointer-events-none grid-rows-[0fr] opacity-0'
            }`}
        >
            <div className="min-h-0 overflow-hidden">
                <div className={`terminal-panel ${tall ? 'is-tall' : ''}`}>
                    <button
                        type="button"
                        onClick={onClose}
                        aria-label="Close terminal panel"
                        tabIndex={open ? 0 : -1}
                        className="terminal-close"
                    >
                        <svg
                            viewBox="0 0 24 24"
                            aria-hidden
                            className="h-3.5 w-3.5"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2"
                            strokeLinecap="round"
                        >
                            <path d="M6 6l12 12M18 6 6 18" />
                        </svg>
                    </button>
                    <button
                        type="button"
                        onClick={() => setTall(t => !t)}
                        aria-label={tall ? 'Make terminal smaller' : 'Make terminal taller'}
                        aria-pressed={tall}
                        className="terminal-close terminal-size"
                    >
                        <svg
                            viewBox="0 0 24 24"
                            aria-hidden
                            className="h-3.5 w-3.5"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                        >
                            <path d={tall ? 'm7 4 5 5 5-5M7 20l5-5 5 5' : 'm7 9 5-5 5 5M7 15l5 5 5-5'} />
                        </svg>
                    </button>
                    <div className="terminal-bar" aria-hidden="true">
                        {playing ? 'snake' : editor ? `nano · ${editor.file}` : repl ? 'python' : `teosh · ${pathStr}`}
                    </div>
                    {playing ? (
                        <Snake
                            open={open}
                            onExit={(score, best) => {
                                setPlaying(false)
                                setLines(l => [...l, { text: `snake: scored ${score}, best ${best}`, tone: 'accent' }])
                            }}
                        />
                    ) : editor ? (
                        /* nano-style editor */
                        <div className="terminal-screen flex flex-col font-mono text-[16px] sm:text-[13px]">
                            <textarea
                                key={editor.file}
                                ref={editorRef}
                                defaultValue={editor.content}
                                onKeyDown={onEditorKey}
                                spellCheck={false}
                                autoComplete="off"
                                autoCapitalize="off"
                                autoCorrect="off"
                                aria-label={`Editing ${editor.file}`}
                                tabIndex={open ? 0 : -1}
                                className="flex-1 resize-none bg-transparent px-3.5 py-3 leading-relaxed text-slate-100 caret-emerald-400 outline-none"
                            />
                            {/* Tappable controls so the editor works on touch devices too,
                                not just via Ctrl+S/Ctrl+Enter/Esc keyboard shortcuts. */}
                            <div className="flex items-center gap-2 border-t border-slate-800 px-3 py-2">
                                <button
                                    type="button"
                                    onClick={saveEditorWithMsg}
                                    tabIndex={open ? 0 : -1}
                                    className="rounded px-2.5 py-1 text-[13px] text-slate-200 ring-1 ring-slate-700 transition hover:bg-slate-800 active:bg-slate-700"
                                >
                                    Save
                                </button>
                                <button
                                    type="button"
                                    onClick={runEditorWithPython}
                                    tabIndex={open ? 0 : -1}
                                    className="rounded bg-emerald-600/90 px-2.5 py-1 text-[13px] text-white transition hover:bg-emerald-600 active:bg-emerald-700"
                                >
                                    ▶ Run
                                </button>
                                <button
                                    type="button"
                                    onClick={() => exitEditor(true)}
                                    tabIndex={open ? 0 : -1}
                                    className="rounded px-2.5 py-1 text-[13px] text-slate-400 ring-1 ring-slate-700 transition hover:bg-slate-800 active:bg-slate-700"
                                >
                                    Exit
                                </button>
                                <span className="ml-auto hidden text-[12px] text-slate-400 sm:inline">
                                    ^S save · ^↵ run · esc exit · tab indent
                                </span>
                            </div>
                        </div>
                    ) : (
                        /* screen */
                        <div
                            ref={scrollRef}
                            onClick={() => {
                                if (!window.getSelection()?.toString()) inputRef.current?.focus()
                            }}
                            role="log"
                            aria-label="Terminal output"
                            className="terminal-screen overflow-y-auto overscroll-contain px-3.5 py-3 font-mono text-[13px] leading-relaxed"
                        >
                            {lines.map((line, i) => (
                                <div
                                    key={i}
                                    className={`min-h-[1.625em] whitespace-pre-wrap break-words ${
                                        toneClass[line.tone ?? 'out']
                                    }`}
                                >
                                    {line.prompt && <span className="text-emerald-400">{line.prompt} </span>}
                                    {line.parts ? line.parts.map(renderPart) : renderText(line.text)}
                                </div>
                            ))}
                            {/* prompt line */}
                            <div className="flex items-baseline">
                                <span className="shrink-0 text-emerald-400">{livePrompt}&nbsp;</span>
                                <span className="terminal-input">
                                    <span aria-hidden>
                                        <i>{input}</i>
                                        {hint}
                                    </span>
                                    <input
                                        ref={inputRef}
                                        value={input}
                                        onChange={e => setInput(e.target.value)}
                                        onKeyDown={onKeyDown}
                                        spellCheck={false}
                                        autoComplete="off"
                                        autoCapitalize="off"
                                        autoCorrect="off"
                                        enterKeyHint="go"
                                        aria-label="Terminal input"
                                        tabIndex={open ? 0 : -1}
                                        className="w-full min-w-0 flex-1 bg-transparent text-[16px] text-slate-100 sm:text-[13px] caret-emerald-400 outline-none"
                                    />
                                </span>
                            </div>
                        </div>
                    )}
                    {!editor && !repl && !playing && (
                        <div className="terminal-quick" role="group" aria-label="Quick commands">
                            {QUICK_COMMANDS.map(command => (
                                <button key={command} type="button" onClick={e => tap(e, command)}>
                                    {command}
                                </button>
                            ))}
                        </div>
                    )}
                </div>
            </div>
        </div>
    )
}
