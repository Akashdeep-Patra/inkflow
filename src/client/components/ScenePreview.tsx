import { useMemo } from 'react'
import { canvasBackground } from '../lib/theme'
import { useTheme } from '../lib/useTheme'
import { contrastElements, renderSceneSvg } from '../lib/render'
import type { SceneElement } from '../../shared/types'

/**
 * The one preview painter for scene cards and shape pack cards.
 *
 * Both card kinds draw their shapes here, so they cannot drift apart:
 * - The backdrop is the live --canvas-bg token (bg-canvas), never a fixed
 *   light paper colour, so the preview flips with the theme.
 * - The artwork passes through contrastElements, the same ink fix baked
 *   into scene thumbnails, so default dark ink stays readable on dark.
 * - useTheme re-renders this on a theme change, so no stored picture can
 *   go stale the way a baked thumbnail needs its thumbTick redraw.
 */
export function ScenePreview({
  elements,
  className,
  title,
}: {
  elements: SceneElement[]
  className?: string
  title?: string
}) {
  const [theme] = useTheme()
  const html = useMemo(() => {
    const background = canvasBackground()
    return renderSceneSvg(contrastElements(elements, background), {
      background,
    }).svg
    // theme is not read in the body; it is the redraw signal. The token
    // value itself is read live, so the output always matches the screen.
  }, [elements, theme])

  return (
    <div
      className={className}
      title={title}
      aria-hidden={title ? undefined : true}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  )
}
