// Single source of truth for the site's content.
// Edit this file to update anything shown on the page.

import snapshots from './stats.json'

// The few buckets the chips are grouped into on the homepage. Order here is the
// order the sections render in.
export const categories = ['Projects', 'Games', 'Work & Research', 'Play & Photography'] as const
export type LinkCategory = (typeof categories)[number]

// A single metric shown in a chip's hover/focus card (e.g. { label: 'Streak', value: '794 days' }).
export type LinkStat = { label: string; value: string }
export type StatsId = keyof typeof snapshots
export type StatsSnapshot = { checkedAt: string; stats: LinkStat[] }
export const statsSnapshots: Record<StatsId, StatsSnapshot> = snapshots

export type LinkItem = {
    label: string
    href?: string // omit/empty to hide the link, unless `status` says why there is none
    status?: 'Private' // a lock on the button, and a label in the card in place of Open
    icon: string // local icon asset, tinted through a mask unless iconStyle is original
    iconStyle?: 'original' // preserve a brand asset's own colors
    color: string // brand color for the icon
    colorDark?: string // override for dark mode when the brand color is too dark to read
    qrcode?: string // for QR-only links like WeChat
    handle?: string // for copy-on-click handles with no URL (e.g. Discord)
    category: LinkCategory // which grouped section the chip lives in
    meta?: string // short subtitle shown in the hover card (\u00a0 keeps a dot off the start of a line)
    description?: string // project introduction shown in the hover/focus/tap preview
    tags?: string[] // a few useful features or topics for project previews
    preview?: {
        mode:
            | 'crown'
            | 'royale'
            | 'rift'
            | 'kings'
            | 'postcard'
            | 'chess'
            | 'xiangqi'
            | 'go'
            | 'videos'
            | 'finos'
            | 'quod'
            | 'ideas'
        videos?: {
            id: string
            title: string
            shortTitle: string
            image: string
            clip: string
            start: number
        }[]
    }
    stats?: LinkStat[] // optional metrics revealed on hover/focus
    statsId?: StatsId // public browser refresh, or a dated snapshot when CORS is unavailable
    statsSource?: string // community provider attribution, when the platform has no public browser API
    stravaSummary?: string // official, public weekly-summary iframe copied from the athlete profile
}

export const profile = {
    name: 'Teo Zeng',
    // Canonical origin, used for the canonical link, Open Graph URLs and the sitemap.
    url: 'https://teozeng.dev',
    // Third-person summary for search results and link previews. The first-person
    // `tagline` below is what the page itself renders.
    description: 'Teo Zeng — data scientist and machine-learning researcher in Greater Boston.',
    jobTitle: 'Data Scientist',
    location: 'Greater Boston',
    tagline:
        'Data scientist in Greater Boston. I build forecasting tools, math software and browser games. Off the clock: basketball, running, travel and video games.',
    avatar: '/user/shifu.webp',
    // Attribution for the avatar image (shown on hover).
    avatarCredit: 'Master Shifu — Kung Fu Panda © DreamWorks Animation',
}

export const links: LinkItem[] = [
    // ── Work & Research ──────────────────────────────────────────────
    {
        label: 'LeetCode',
        href: 'https://leetcode.com/u/user5137/',
        icon: '/icons/leetcode.svg',
        color: '#FFA116',
        category: 'Work & Research',
        meta: '@user5137',
        statsId: 'leetcode',
        statsSource: 'LeetCard',
        stats: statsSnapshots.leetcode.stats,
    },
    {
        label: 'Kaggle',
        href: 'https://www.kaggle.com/sirteo',
        icon: '/icons/kaggle.svg',
        color: '#20BEFF',
        category: 'Work & Research',
        meta: '@sirteo',
        statsId: 'kaggle',
        stats: statsSnapshots.kaggle.stats,
    },
    {
        label: 'Blog',
        href: 'https://teozeng.dev/blogs/',
        icon: '/icons/blog.svg',
        color: '#0EA5E9',
        category: 'Work & Research',
        meta: 'Research notebook',
        statsId: 'blog',
        stats: statsSnapshots.blog.stats,
    },
    {
        label: 'LinkedIn',
        href: 'https://www.linkedin.com/in/teozeng/',
        icon: '/icons/linkedin.svg',
        color: '#0A66C2',
        colorDark: '#4DA3E4',
        category: 'Work & Research',
        meta: 'in/teozeng',
        statsId: 'linkedin',
        stats: statsSnapshots.linkedin.stats,
    },
    {
        label: 'Google Scholar',
        href: 'https://scholar.google.com/citations?user=lLhU3igAAAAJ&hl=en',
        icon: '/icons/googlescholar.svg',
        color: '#4285F4',
        category: 'Work & Research',
        meta: 'Publications',
        statsId: 'scholar',
        stats: statsSnapshots.scholar.stats,
    },
    {
        label: 'GitHub',
        href: 'https://github.com/Sir-Teo',
        icon: '/icons/github.svg',
        color: '#181717',
        colorDark: '#f0f6fc',
        category: 'Work & Research',
        meta: '@Sir-Teo',
        statsId: 'github',
        stats: statsSnapshots.github.stats,
    },

    // ── Play & Photography ───────────────────────────────────────────
    {
        label: 'Strava',
        href: 'https://www.strava.com/athletes/206183585',
        icon: '/icons/strava.svg',
        color: '#FC4C02',
        category: 'Play & Photography',
        meta: 'This week in motion',
        stravaSummary:
            'https://www.strava.com/athletes/206183585/activity-summary/9ff06a679bccbf2e555dc5c4088ade021db852c0',
    },
    {
        label: 'Duolingo',
        href: 'https://www.duolingo.com/profile/sirteo',
        icon: '/icons/duolingo.webp',
        iconStyle: 'original',
        color: '#58CC02',
        category: 'Play & Photography',
        meta: '@sirteo',
        statsId: 'duolingo',
        statsSource: 'Duo Streak Tracker',
        stats: statsSnapshots.duolingo.stats,
    },

    {
        label: 'OGS',
        href: 'https://online-go.com/user/view/622443',
        icon: '/icons/online-go.svg',
        color: '#1F2937',
        colorDark: '#cbd5e1',
        category: 'Play & Photography',
        meta: 'Go (Weiqi)',
        statsId: 'ogs',
        stats: statsSnapshots.ogs.stats,
    },
    {
        label: 'Gallery',
        href: 'https://teozeng.dev/sir-teo.github.io-archive/gallery/index.html',
        icon: '/icons/gallery.svg',
        color: '#7C3AED',
        colorDark: '#a78bfa',
        category: 'Play & Photography',
        meta: 'Personal photo gallery',
        statsId: 'gallery',
        stats: statsSnapshots.gallery.stats,
    },
]

// Kept separate from identity/profile links so projects do not become Person.sameAs URLs.
export const projects: LinkItem[] = [
    // ── Projects ─────────────────────────────────────────────────────
    {
        label: 'relflow',
        href: 'https://www.relflow.ai/latest/',
        icon: '/icons/relflow.svg',
        color: '#185A3C',
        colorDark: '#68B78A',
        category: 'Projects',
        meta: 'Featureless predictive modeling',
        statsId: 'relflow',
        stats: statsSnapshots.relflow.stats,
    },
    {
        label: 'FinOS AgentLab',
        href: 'https://finos.teozeng.dev/',
        icon: '/icons/finos.svg',
        color: '#0284C7',
        colorDark: '#38BDF8',
        category: 'Projects',
        meta: 'Financial research workspace',
        preview: {
            mode: 'finos',
        },
    },
    {
        // The repository is private and has no public page; add an href once it does.
        label: 'StatsEye',
        icon: '/icons/statseye.svg',
        color: '#EA580C',
        colorDark: '#FB923C',
        category: 'Projects',
        meta: 'Sports forecasting engine',
        status: 'Private',
    },
    {
        label: 'Quod',
        href: 'https://github.com/Sir-Teo/quod',
        icon: '/icons/quod.svg',
        color: '#006C10',
        colorDark: '#53C556',
        category: 'Projects',
        meta: 'Computer algebra that checks its answers',
        preview: { mode: 'quod' },
    },
    {
        label: 'Explainer videos',
        href: 'https://www.youtube.com/@teozeng3999/videos',
        icon: '/icons/youtube.svg',
        color: '#FF0000',
        category: 'Projects',
        meta: 'Physics and AI, animated',
        preview: {
            mode: 'videos',
            videos: [
                {
                    id: 'o0ENWGEVJm0',
                    title: 'How Large Language Models Work',
                    shortTitle: 'Language models',
                    image: '/previews/clip-llm.webp',
                    clip: '/previews/clip-llm.mp4',
                    start: 620,
                },
                {
                    id: 'aaPbLBw0ZYc',
                    title: 'Quantum Mechanics, Visualized',
                    shortTitle: 'Quantum mechanics',
                    image: '/previews/clip-quantum.webp',
                    clip: '/previews/clip-quantum.mp4',
                    start: 1370,
                },
                {
                    id: 'vdroXP5hjjQ',
                    title: 'General Relativity, Derived',
                    shortTitle: 'General relativity',
                    image: '/previews/clip-relativity.webp',
                    clip: '/previews/clip-relativity.mp4',
                    start: 1145,
                },
            ],
        },
    },
    {
        label: 'Ideas, Visualized',
        href: 'https://teozeng.dev/theorems-visualizations/',
        icon: '/icons/ideas.svg',
        color: '#7C3AED',
        colorDark: '#A78BFA',
        category: 'Projects',
        meta: 'An interactive atlas of ideas',
        preview: { mode: 'ideas' },
    },

    // ── Games ────────────────────────────────────────────────────────
    {
        label: 'Crown & Clan',
        href: 'https://coc.teozeng.dev/',
        icon: '/icons/castle.svg',
        color: '#E9A409',
        category: 'Games',
        meta: 'Village-building strategy',
        preview: { mode: 'crown' },
    },
    {
        label: 'Clash Royale',
        href: 'https://teozeng.dev/web-clash-royale/',
        icon: '/icons/royale.svg',
        color: '#D39619',
        colorDark: '#FBCB58',
        category: 'Games',
        meta: 'Real-time card battles',
        preview: { mode: 'royale' },
    },
    {
        label: 'Summoner’s Rift',
        href: 'https://teozeng.dev/web-lol/',
        icon: '/icons/swords.svg',
        color: '#B68B3C',
        colorDark: '#E4BF72',
        category: 'Games',
        meta: 'Browser MOBA',
        preview: { mode: 'rift' },
    },
    {
        label: 'Honor of Kings',
        href: 'https://teozeng.dev/web-honor-of-kings/',
        icon: '/icons/kings.svg',
        color: '#2F5FD0',
        colorDark: '#8FB2FF',
        category: 'Games',
        meta: '5v5 browser MOBA',
        preview: { mode: 'kings' },
    },
    {
        label: 'San Andreas',
        href: 'https://teozeng.dev/web-gta/',
        icon: '/icons/palm.svg',
        color: '#16A34A',
        colorDark: '#4ADE80',
        category: 'Games',
        meta: 'Open-world recreation',
        preview: { mode: 'postcard' },
    },
    {
        label: 'Web Chess',
        href: 'https://teozeng.dev/web-chess/',
        icon: '/icons/chess.svg',
        color: '#81B64C',
        category: 'Games',
        meta: 'Chess\u00a0· play & analyze',
        preview: { mode: 'chess' },
    },
    {
        label: 'Web Xiangqi',
        href: 'https://teozeng.dev/web-xiangqi/',
        icon: '/icons/xiangqi.svg',
        color: '#DC2626',
        colorDark: '#F87171',
        category: 'Games',
        meta: 'Chinese chess\u00a0· play & analyze',
        preview: { mode: 'xiangqi' },
    },
    {
        label: 'Web KaTrain',
        href: 'https://teozeng.dev/web-katrain/',
        icon: '/icons/go-board.svg',
        color: '#7C3AED',
        colorDark: '#A78BFA',
        category: 'Games',
        meta: 'Go / Weiqi\u00a0· play & analyze',
        preview: { mode: 'go' },
    },
]
