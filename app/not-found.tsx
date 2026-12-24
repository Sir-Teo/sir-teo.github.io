import type { Metadata } from 'next'

export const metadata: Metadata = { title: 'Page not found' }

export default function NotFound() {
    return (
        <main className="mx-auto grid min-h-[100dvh] max-w-lg content-center gap-5 px-5">
            <div className="terminal-panel font-mono text-[13px] leading-relaxed text-slate-200">
                <div className="terminal-bar">teosh · ~</div>
                <div className="px-3.5 py-3">
                    <p>
                        <span className="text-emerald-400">teo@aboutme:~$</span> open this-page
                    </p>
                    <h1 className="text-rose-400">404: no such page</h1>
                    <p className="text-slate-400">It may have moved, or the link has a typo.</p>
                </div>
            </div>
            {/* A plain anchor: next/link would add its router code to every first load. */}
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
            <a
                href="/"
                className="link-chip justify-self-start !px-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-400"
            >
                Back to the homepage
            </a>
        </main>
    )
}
