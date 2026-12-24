'use client'
import { useEffect, useRef, useState } from 'react'
import { litMoonPath, moonPhase, moonPhaseName } from './moon'

// Two themes toggle on click: light ↔ dark. The `dark` class on <html> drives
// styling (Tailwind's dark: variant). The initial theme is applied before paint
// by the inline script in app/layout.tsx.
//
// Two easter eggs live here:
//  - The moon icon shows the actual current lunar phase (see moon.ts).
//  - Toggling rapidly triggers a brief solar eclipse: the moon slides across
//    the sun in a darkened, starry sky, then everything settles on whatever
//    theme the last click chose. Purely transient — nothing persists. The
//    terminal's `eclipse` command fires the same event.
type Theme = 'light' | 'dark'
const LABELS: Record<Theme, string> = { light: 'Light', dark: 'Dark' }

const ECLIPSE_CLICKS = 5
const ECLIPSE_WINDOW_MS = 2000
const ECLIPSE_DURATION_MS = 5000 // keep in step with --eclipse in globals.css

function readTheme(): Theme {
    return document.documentElement.classList.contains('dark') ? 'dark' : 'light'
}

function applyTheme(theme: Theme) {
    const c = document.documentElement.classList
    c.toggle('dark', theme === 'dark')
    c.remove('pride') // drop any legacy pride class
    try {
        localStorage.setItem('theme', theme)
    } catch {}
}

export default function ThemeToggle() {
    const [theme, setTheme] = useState<Theme>('light')
    const [phase, setPhase] = useState(0.5) // full moon until mounted (avoids hydration mismatch)
    const [eclipsing, setEclipsing] = useState(false)
    const clicksRef = useRef<number[]>([])
    const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

    useEffect(() => {
        // The terminal can switch themes too, so follow the class rather than our own clicks.
        const follow = () => {
            setTheme(readTheme())
            // The phone browser's bar should match the chosen theme, not only the system's.
            const background = getComputedStyle(document.body).backgroundColor
            document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]').forEach(meta => {
                meta.content = background
            })
        }
        follow()
        setPhase(moonPhase(new Date()))
        const observer = new MutationObserver(follow)
        observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
        window.addEventListener('eclipse', startEclipse)
        return () => {
            observer.disconnect()
            window.removeEventListener('eclipse', startEclipse)
            clearTimeout(timerRef.current)
        }
    }, [])

    const startEclipse = () => {
        clearTimeout(timerRef.current)
        setEclipsing(true)
        timerRef.current = setTimeout(() => setEclipsing(false), ECLIPSE_DURATION_MS)
    }

    const cycle = () => {
        if (eclipsing) return
        const next: Theme = theme === 'dark' ? 'light' : 'dark'
        applyTheme(next)
        setTheme(next)

        const now = Date.now()
        clicksRef.current = [...clicksRef.current.filter(t => now - t < ECLIPSE_WINDOW_MS), now]
        const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
        if (clicksRef.current.length >= ECLIPSE_CLICKS && !reducedMotion) {
            clicksRef.current = []
            startEclipse()
        }
    }

    const title =
        theme === 'dark'
            ? `Dark theme (${moonPhaseName(phase)}) — click to switch`
            : `${LABELS[theme]} theme — click to switch`

    return (
        <>
            {eclipsing && (
                <div aria-hidden className="eclipse-overlay fixed inset-0 z-[60]">
                    <div className="eclipse-stars" />
                    <div className="eclipse-sky">
                        <span className="eclipse-halo" />
                        <span className="eclipse-sun" />
                        <span className="eclipse-disc" />
                        <span className="eclipse-diamond" />
                    </div>
                    <p>totality</p>
                </div>
            )}
            <button
                type="button"
                onClick={cycle}
                aria-label={`Theme: ${LABELS[theme]}. Click to switch.`}
                title={title}
                className="theme-toggle"
            >
                {theme === 'dark' ? <MoonIcon phase={phase} /> : <SunIcon />}
            </button>
        </>
    )
}

function SunRays() {
    return (
        <g stroke="#f59e0b" strokeWidth="2" strokeLinecap="round">
            <line x1="12" y1="2" x2="12" y2="4.4" />
            <line x1="12" y1="19.6" x2="12" y2="22" />
            <line x1="2" y1="12" x2="4.4" y2="12" />
            <line x1="19.6" y1="12" x2="22" y2="12" />
            <line x1="4.9" y1="4.9" x2="6.6" y2="6.6" />
            <line x1="17.4" y1="17.4" x2="19.1" y2="19.1" />
            <line x1="4.9" y1="19.1" x2="6.6" y2="17.4" />
            <line x1="17.4" y1="6.6" x2="19.1" y2="4.9" />
        </g>
    )
}

function SunIcon() {
    return (
        <svg viewBox="0 0 24 24" role="img" aria-hidden className="h-5 w-5">
            <defs>
                <radialGradient id="theme-toggle-sun-core" cx="50%" cy="45%" r="60%">
                    <stop offset="0%" stopColor="#fde68a" />
                    <stop offset="100%" stopColor="#f59e0b" />
                </radialGradient>
            </defs>
            <SunRays />
            <circle cx="12" cy="12" r="4.6" fill="url(#theme-toggle-sun-core)" />
        </svg>
    )
}

function MoonIcon({ phase }: { phase: number }) {
    return (
        <svg viewBox="0 0 24 24" role="img" aria-hidden className="h-5 w-5">
            <defs>
                <linearGradient
                    id="theme-toggle-moon-grad"
                    x1="3"
                    y1="3"
                    x2="21"
                    y2="21"
                    gradientUnits="userSpaceOnUse"
                >
                    <stop offset="0%" stopColor="#e0e7ff" />
                    <stop offset="100%" stopColor="#818cf8" />
                </linearGradient>
            </defs>
            {/* Shadowed disc, then the sunlit portion for today's phase on top. */}
            <circle cx="12" cy="12" r="8" fill="#334155" stroke="#475569" strokeWidth="0.75" />
            <path d={litMoonPath(phase, 12, 12, 8)} fill="url(#theme-toggle-moon-grad)" />
            <circle cx="9.5" cy="10" r="1.3" fill="#1e293b" fillOpacity="0.18" />
            <circle cx="14" cy="14.5" r="0.9" fill="#1e293b" fillOpacity="0.18" />
        </svg>
    )
}
