import type { CSSProperties, ReactNode } from 'react'
import type { LinkItem } from '../data/profile'
import IconMask, { LockIcon } from './LinkIcon'

export function ExternalArrow() {
    return (
        <svg
            viewBox="0 0 20 20"
            width="14"
            height="14"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.4"
            aria-hidden="true"
        >
            <path d="M5 15 15 5M5 5h10v10" />
        </svg>
    )
}

// Say what the click does: games are played, videos watched, everything else opened.
function actionFor(link: LinkItem) {
    const mode = link.preview?.mode
    if (!mode || mode === 'finos' || mode === 'quod' || mode === 'ideas') return 'Open'
    return mode === 'videos' ? 'Watch' : 'Play'
}

// One header for every card: what it is, a line about it, and a clear way in.
export function PreviewHeader({
    link,
    action,
    children,
}: {
    link: LinkItem
    action?: ReactNode
    children?: ReactNode
}) {
    const verb = actionFor(link)
    return (
        <header className="preview-header" style={{ '--ic': link.color, '--icd': link.colorDark } as CSSProperties}>
            <span className="link-badge">
                <IconMask link={link} className={link.iconStyle === 'original' ? 'h-full w-full' : 'h-5 w-5'} />
            </span>
            <div className="preview-heading">
                <h3>{link.label}</h3>
                {link.meta && <p>{link.meta}</p>}
            </div>
            <div className="preview-actions">
                {action ??
                    (link.href ? (
                        <a
                            className="preview-open"
                            href={link.href}
                            target={link.href.startsWith('mailto:') ? undefined : '_blank'}
                            rel="noopener noreferrer"
                            aria-label={`${verb} ${link.label}`}
                        >
                            {verb}
                            <ExternalArrow />
                        </a>
                    ) : (
                        link.status && (
                            <span className="preview-status">
                                <LockIcon />
                                {link.status}
                            </span>
                        )
                    ))}
                {children}
            </div>
        </header>
    )
}

export function PreviewClose({ label, onClose }: { label: string; onClose: () => void }) {
    return (
        <button
            type="button"
            className="preview-icon-action preview-close"
            onClick={onClose}
            aria-label={label}
            title="Close"
        >
            <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
                <path d="m4 4 8 8M12 4l-8 8" fill="none" stroke="currentColor" strokeWidth="1.4" />
            </svg>
        </button>
    )
}
