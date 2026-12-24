// Stand-in for next/image in the published bundle; every image here is `unoptimized`.
import type { ImgHTMLAttributes } from 'react'

export default function Image({
    unoptimized: _unoptimized,
    ...props
}: ImgHTMLAttributes<HTMLImageElement> & { unoptimized?: boolean }) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img alt="" {...props} />
}
