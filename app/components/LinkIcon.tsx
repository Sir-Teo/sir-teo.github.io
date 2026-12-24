import type { CSSProperties } from 'react'
import type { LinkItem } from '../data/profile'

// Most icons are tinted silhouettes; original brand assets preserve their colors.
// The published bundle reads icons from CSS variables that scripts/lighten.mjs puts in the page.
const iconUrl = (icon: string) =>
    process.env.INLINE_ICONS ? `var(--icon-${icon.replace(/^.*\/|\.svg$/g, '')})` : `url(${icon})`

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
