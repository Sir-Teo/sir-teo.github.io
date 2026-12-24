// Browser entry for the published page. scripts/lighten.mjs bundles this with
// Preact in place of React + the Next.js runtime (about 10x less JavaScript) and
// hydrates the HTML that `next build` rendered. `next dev` does not use it.
import { hydrateRoot } from 'react-dom/client'
import Links from '../components/Links'
import ThemeToggle from '../components/ThemeToggle'

const theme = document.getElementById('theme-root')
const links = document.getElementById('links-root')
if (theme) hydrateRoot(theme, <ThemeToggle />)
if (links) {
    hydrateRoot(links, <Links />)
    // Once the page has settled, fetch the hover-card code so the first card is instant.
    const warm = () => void import('../components/StatCard')
    if ('requestIdleCallback' in window) window.requestIdleCallback(warm, { timeout: 3000 })
    else setTimeout(warm, 1500)
}
