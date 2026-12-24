import type { CSSProperties } from 'react'
import type { LinkItem } from '../data/profile'

// Most icons are tinted silhouettes; original brand assets preserve their colors.
// The published bundle reads icons from CSS variables that scripts/lighten.mjs puts in the page.
const iconUrl = (icon: string) =>
    process.env.INLINE_ICONS ? `var(--icon-${icon.replace(/^.*\/|\.svg$/g, '')})` : `url(${icon})`

// Marks a project that has no public page.
export function LockIcon() {
    return (
        <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true" className="shrink-0">
            <path d="M5.25 7V5a2.75 2.75 0 0 1 5.5 0v2" fill="none" stroke="currentColor" strokeWidth="1.5" />
            <rect x="3" y="7" width="10" height="7" rx="1.8" fill="currentColor" />
        </svg>
    )
}

export default function IconMask({ link, className = 'h-4 w-4' }: { link: LinkItem; className?: string }) {
    if (link.iconStyle === 'original') {
        return (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={link.icon} alt="" width={18} height={18} className={`shrink-0 rounded-[4px] ${className}`} />
        )
    }
    return (
        <span
            aria-hidden
            className={`link-icon shrink-0 ${className}`}
            style={
                {
                    '--ic': link.color,
                    '--icd': link.colorDark,
                    maskImage: iconUrl(link.icon),
                    WebkitMaskImage: iconUrl(link.icon),
                    maskRepeat: 'no-repeat',
                    WebkitMaskRepeat: 'no-repeat',
                    maskPosition: 'center',
                    WebkitMaskPosition: 'center',
                    maskSize: 'contain',
                    WebkitMaskSize: 'contain',
                } as CSSProperties
            }
        />
    )
}
