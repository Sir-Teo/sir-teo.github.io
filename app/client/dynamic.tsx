// Stand-in for next/dynamic in the published bundle: render `loading`, then the component.
import { useEffect, useState, type ComponentType, type ReactNode } from 'react'

export default function dynamic<P extends object>(
    load: () => Promise<{ default: ComponentType<P> }>,
    options: { loading?: () => ReactNode; ssr?: boolean } = {}
) {
    let Loaded: ComponentType<P> | undefined
    return function Dynamic(props: P) {
        const [, ready] = useState(Boolean(Loaded))
        useEffect(() => {
            if (Loaded) return
            let mounted = true
            load().then(
                module => {
                    Loaded = module.default
                    if (mounted) ready(true)
                },
                () => undefined // offline or a stale page: reopening tries again
            )
            return () => {
                mounted = false
            }
        }, [])
        return Loaded ? <Loaded {...props} /> : options.loading?.() ?? null
    }
}
