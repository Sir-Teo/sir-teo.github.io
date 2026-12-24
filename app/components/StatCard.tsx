'use client'

import { useLayoutEffect, useRef, useState, type RefObject } from 'react'
import type { LinkItem } from '../data/profile'
import ProjectPreview from './ProjectPreview'
import useProfileStats from './useProfileStats'
import StravaSummary from './StravaSummary'
import { PreviewClose, PreviewHeader } from './PreviewControls'

type TooltipPosition = {
    left: number
    top: number
    origin: string // the point on the card nearest its button, so it grows out of it
}

// Compact project previews and profile stats share the same anchored surface.
// Padding bridges the pointer's path from the chip to the visible surface.
export default function StatCard({
    link,
    triggerRef,
    id,
    onCopy,
    copyStatus,
    onClose,
}: {
    link: LinkItem
    triggerRef: RefObject<HTMLElement | null>
    id: string
    onCopy?: () => void
    copyStatus?: 'idle' | 'copied' | 'showing'
    onClose: () => void
}) {
    const cardRef = useRef<HTMLDivElement>(null)
    const [position, setPosition] = useState<TooltipPosition | null>(null)
    const { stats: refreshedStats, freshness, checkedAt, current, unavailable } = useProfileStats(link.statsId)
    const stats = refreshedStats ?? link.stats
    const headerOnly = !link.handle && !link.stravaSummary && !stats?.length

    useLayoutEffect(() => {
        let frame: number | null = null
        const updatePosition = () => {
            frame = null
            const trigger = triggerRef.current
            const card = cardRef.current
            if (!trigger || !card) return

            const triggerRect = trigger.getBoundingClientRect()
            const margin = 12
            const availableWidth = Math.max(0, window.innerWidth - margin * 2)
            const cardWidth = Math.min(card.offsetWidth || 240, availableWidth)
            // Includes the padding that bridges the gap between chip and card.
            const cardHeight = card.offsetHeight || 120
            const preferredTop = triggerRect.top - cardHeight
            const opensAbove = preferredTop >= margin
            const top = opensAbove
                ? preferredTop
                : Math.min(triggerRect.bottom, window.innerHeight - cardHeight - margin)
            // In a short window a tall card may fit neither above nor below. Open it
            // beside its button then, so it never covers what it belongs to.
            const gap = 8
            const roomRight = triggerRect.right + gap + cardWidth <= window.innerWidth - margin
            const roomLeft = triggerRect.left - gap - cardWidth >= margin
            const beside =
                !opensAbove && triggerRect.bottom + cardHeight > window.innerHeight - margin && (roomRight || roomLeft)
            const centeredLeft = beside
                ? roomRight
                    ? triggerRect.right + gap
                    : triggerRect.left - gap - cardWidth
                : triggerRect.left + triggerRect.width / 2 - cardWidth / 2
            const left = Math.min(Math.max(centeredLeft, margin), window.innerWidth - cardWidth - margin)

            // Keep every control reachable near the viewport edges.
            const clampedTop = Math.max(margin, Math.min(top, window.innerHeight - cardHeight - margin))
            const next = {
                left,
                top: clampedTop,
                origin: beside
                    ? `${roomRight ? '0%' : '100%'} ${Math.round(
                          triggerRect.top + triggerRect.height / 2 - clampedTop
                      )}px`
                    : `${Math.round(triggerRect.left + triggerRect.width / 2 - left)}px ${opensAbove ? '100%' : '0%'}`,
            }
            setPosition(current =>
                current?.left === next.left && current.top === next.top && current.origin === next.origin
                    ? current
                    : next
            )
        }

        // A scroll can dispatch repeatedly within one frame. Measure only once,
        // and keep React idle when the anchored position has not changed.
        const schedulePosition = () => {
            if (frame === null) frame = window.requestAnimationFrame(updatePosition)
        }
        updatePosition()
        const observer = new ResizeObserver(schedulePosition)
        if (cardRef.current) observer.observe(cardRef.current)
        window.addEventListener('resize', schedulePosition)
        window.addEventListener('scroll', schedulePosition, { capture: true, passive: true })

        return () => {
            if (frame !== null) window.cancelAnimationFrame(frame)
            observer.disconnect()
            window.removeEventListener('resize', schedulePosition)
            window.removeEventListener('scroll', schedulePosition, true)
        }
    }, [triggerRef])

    return (
        <div
            id={id}
            ref={cardRef}
            role="dialog"
            data-hover-card=""
            data-preview={link.preview?.mode}
            aria-label={`${link.label} ${link.preview ? 'preview' : 'details'}`}
            style={{
                left: position?.left ?? 0,
                top: position?.top ?? 0,
                transformOrigin: position?.origin,
                width: link.preview
                    ? link.preview.mode === 'videos'
                        ? 'var(--video-preview-width, 26rem)'
                        : ['chess', 'xiangqi', 'go'].includes(link.preview.mode)
                        ? 'var(--review-preview-width, 22rem)'
                        : '24rem'
                    : link.stravaSummary
                    ? '20rem'
                    : '18rem',
                maxWidth: 'calc(100vw - 1.5rem)',
                visibility: position ? 'visible' : 'hidden',
            }}
            // py-2 keeps the visible surface clear of the chip while leaving the box
            // flush against it, so crossing the gap never counts as leaving.
            className={`fixed z-50 py-2 motion-safe:transition-[transform,opacity] motion-safe:duration-200 motion-safe:ease-[cubic-bezier(.2,.9,.3,1)] ${
                position ? 'scale-100 opacity-100' : 'scale-95 opacity-0'
            }`}
        >
            {link.preview ? (
                <ProjectPreview link={link} onClose={onClose} />
            ) : (
                <div className={`project-preview profile-card ${headerOnly ? 'profile-card-bare' : ''}`}>
                    <PreviewHeader
                        link={link}
                        action={
                            onCopy && (
                                <button
                                    type="button"
                                    className="preview-icon-action"
                                    onClick={onCopy}
                                    aria-label={copyStatus === 'copied' ? 'Handle copied' : 'Copy handle'}
                                    title={copyStatus === 'copied' ? 'Copied' : 'Copy handle'}
                                >
                                    <svg
                                        viewBox="0 0 20 20"
                                        width="14"
                                        height="14"
                                        fill="none"
                                        stroke="currentColor"
                                        strokeWidth="1.4"
                                        aria-hidden="true"
                                    >
                                        {copyStatus === 'copied' ? (
                                            <path d="m4 10 4 4 8-9" />
                                        ) : (
                                            <>
                                                <rect x="7" y="7" width="9" height="10" rx="2" />
                                                <path d="M12 7V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h2" />
                                            </>
                                        )}
                                    </svg>
                                </button>
                            )
                        }
                    >
                        <PreviewClose onClose={onClose} label={`Close ${link.label} details`} />
                    </PreviewHeader>
                    {link.handle && <p className="profile-card-meta">{link.handle}</p>}
                    {link.stravaSummary && <StravaSummary src={link.stravaSummary} />}
                    {stats && stats.length > 0 && (
                        <>
                            <dl className="profile-card-stats" aria-label={`${link.label} stats`}>
                                {stats.map(stat => (
                                    <div key={stat.label}>
                                        <dt>{stat.label}</dt>
                                        <dd data-numeric={/^[\d,.+−%-]+$/.test(stat.value)}>{stat.value}</dd>
                                    </div>
                                ))}
                            </dl>
                            <div
                                className="profile-card-status"
                                role="status"
                                title={[
                                    checkedAt ? new Date(checkedAt).toLocaleString() : 'Saved profile snapshot',
                                    unavailable ? 'Refresh unavailable' : '',
                                    link.statsSource ? `Source: ${link.statsSource}` : '',
                                ]
                                    .filter(Boolean)
                                    .join(' · ')}
                            >
                                <span>
                                    {current && <i aria-hidden="true" />}
                                    {freshness}
                                </span>
                                {link.statsSource && <span>{link.statsSource}</span>}
                                {unavailable && <span className="sr-only">Refresh unavailable</span>}
                            </div>
                        </>
                    )}
                    <span className="sr-only" role="status">
                        {copyStatus === 'copied'
                            ? 'Handle copied'
                            : copyStatus === 'showing'
                            ? 'Select the handle to copy.'
                            : ''}
                    </span>
                </div>
            )}
        </div>
    )
}
