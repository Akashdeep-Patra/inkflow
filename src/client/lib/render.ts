import rough from 'roughjs'
import { getStroke } from 'perfect-freehand'
import type { Point, SceneElement } from '../../shared/types'
import { boundsOf, elementBounds } from './geometry'
import { fontStack } from './fonts'


const generator = rough.generator()

type RoughOptions = {
  seed: number
  roughness: number
  bowing: number
  stroke: string
  strokeWidth: number
  fill?: string
  fillStyle: string
  fillWeight?: number
  hachureGap?: number
  strokeLineDash?: number[]
  disableMultiStroke?: boolean
  preserveVertices?: boolean
}

type RenderPath = { d: string; stroke?: string; strokeWidth?: number; fill?: string }

const roughCache = new Map<string, string>()
const pathCache = new Map<string, RenderPath[]>()
const ROUGH_CACHE_LIMIT = 4000
const metricsCache = new Map<string, number>()
const wrapCache = new Map<string, string[]>()

export const HAND_FONT = fontStack('caveat')
export const NORMAL_FONT = fontStack('inter')
export const CODE_FONT = fontStack('mono')
export const DEFAULT_LINE_HEIGHT = 1.25

export function escapeXml(value: string) {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

let measureContext: CanvasRenderingContext2D | null | undefined
function metricsContext() {
  if (measureContext !== undefined) return measureContext
  if (typeof document === 'undefined') {
    measureContext = null
    return null
  }
  measureContext = document.createElement('canvas').getContext('2d')
  return measureContext
}

export function fontCss(el: Pick<SceneElement, 'fontFamily' | 'fontSize' | 'fontWeight' | 'fontStyle'>) {
  const size = el.fontSize ?? 20
  const weight = el.fontWeight === 'bold' ? '700' : '400'
  const style = el.fontStyle === 'italic' ? 'italic' : 'normal'
  return `${style} ${weight} ${size}px ${fontStack(el.fontFamily)}`
}

function letterSpacingOf(el: Pick<SceneElement, 'letterSpacing'>) {
  return Number.isFinite(el.letterSpacing) ? (el.letterSpacing as number) : 0
}

export function measureText(text: string, el: Pick<SceneElement, 'fontFamily' | 'fontSize' | 'fontWeight' | 'fontStyle' | 'letterSpacing'>) {
  if (!text) return 0
  const font = fontCss(el)
  const spacing = letterSpacingOf(el)
  const key = `${font}|${spacing}|${text}`
  const cached = metricsCache.get(key)
  if (cached !== undefined) return cached
  const context = metricsContext()
  let width: number
  if (context) {
    context.font = font
    if ('letterSpacing' in context) {
      ;(context as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = `${spacing}px`
    }
    width = context.measureText(text).width
  } else {
    width = text.length * (el.fontSize ?? 20) * 0.55 + text.length * spacing
  }
  if (metricsCache.size > 5000) metricsCache.clear()
  metricsCache.set(key, width)
  return width
}

export function wrapText(
  text: string,
  width: number,
  el: Pick<SceneElement, 'fontFamily' | 'fontSize' | 'fontWeight' | 'fontStyle' | 'letterSpacing'>,
): string[] {
  const spacing = letterSpacingOf(el)
  const key = `${fontCss(el)}|${spacing}|${Math.round(width)}|${text}`
  const cached = wrapCache.get(key)
  if (cached) return cached
  const lines: string[] = []
  const maxWidth = Math.max(width, 8)
  for (const paragraph of text.split('\n')) {
    if (!paragraph) {
      lines.push('')
      continue
    }
    let line = ''
    for (const word of paragraph.split(/\s+/)) {
      const candidate = line ? `${line} ${word}` : word
      if (!line || measureText(candidate, el) <= maxWidth) {
        line = candidate
        continue
      }
      if (measureText(word, el) > maxWidth && !line) {
        let chunk = ''
        for (const char of word) {
          if (measureText(chunk + char, el) > maxWidth && chunk) {
            lines.push(chunk)
            chunk = char
          } else chunk += char
        }
        line = chunk
        continue
      }
      lines.push(line)
      line = word
    }
    lines.push(line)
  }
  if (wrapCache.size > 1500) wrapCache.clear()
  wrapCache.set(key, lines)
  return lines
}

function strokeDash(el: SceneElement): number[] | undefined {
  const width = Math.max(0.5, el.strokeWidth)
  if (el.strokeStyle === 'dashed') return [width * 3.5, width * 2.5]
  if (el.strokeStyle === 'dotted') return [0.1, width * 2.2]
  return undefined
}

/**
 * The points that are actually drawn for an arrow or line. "sharp" keeps the
 * stored polyline, "round" smooths every corner, and "elbow" routes between
 * the points at right angles, the way a diagram connector does.
 */
export function routePoints(el: SceneElement): Point[] {
  const points = el.points ?? []
  if (points.length < 2) return points
  if (el.arrowType === 'elbow') {
    const out: Point[] = [points[0]!]
    for (let i = 1; i < points.length; i++) {
      const from = out[out.length - 1]!
      const to = points[i]!
      if (Math.abs(from.x - to.x) > 0.5 && Math.abs(from.y - to.y) > 0.5) {
        // Go along the longer side first, so the corner sits where a reader
        // expects it.
        if (Math.abs(to.x - from.x) >= Math.abs(to.y - from.y)) out.push({ x: to.x, y: from.y })
        else out.push({ x: from.x, y: to.y })
      }
      out.push(to)
    }
    return out
  }
  if (el.arrowType === 'round') return roundCorners(points, Math.max(40, el.strokeWidth * 8))
  return points
}

/** Replace each corner with a short quadratic curve, sampled into points. */
function roundCorners(points: Point[], radius: number): Point[] {
  const out: Point[] = [points[0]!]
  for (let i = 1; i < points.length - 1; i++) {
    const corner = points[i]!
    const prev = out[out.length - 1]!
    const next = points[i + 1]!
    const inLen = Math.hypot(prev.x - corner.x, prev.y - corner.y)
    const outLen = Math.hypot(next.x - corner.x, next.y - corner.y)
    if (inLen < 0.5 || outLen < 0.5) {
      out.push(corner)
      continue
    }
    const r = Math.min(radius, inLen / 2, outLen / 2)
    const start = { x: corner.x + ((prev.x - corner.x) / inLen) * r, y: corner.y + ((prev.y - corner.y) / inLen) * r }
    const end = { x: corner.x + ((next.x - corner.x) / outLen) * r, y: corner.y + ((next.y - corner.y) / outLen) * r }
    const steps = 8
    for (let s = 0; s <= steps; s++) {
      const k = s / steps
      const x = (1 - k) * (1 - k) * start.x + 2 * (1 - k) * k * corner.x + k * k * end.x
      const y = (1 - k) * (1 - k) * start.y + 2 * (1 - k) * k * corner.y + k * k * end.y
      out.push({ x, y })
    }
  }
  out.push(points[points.length - 1]!)
  return out
}

function hasFill(el: SceneElement) {
  return Boolean(el.backgroundColor) && el.backgroundColor !== 'transparent'
}

function roughOptions(el: SceneElement): RoughOptions {
  return {
    seed: el.seed || 1,
    roughness: Math.max(0, el.roughness),
    bowing: el.roughness > 0.2 ? 1 : 0,
    stroke: el.strokeColor || '#1e1e1e',
    strokeWidth: Math.max(0.5, el.strokeWidth),
    fill: hasFill(el) ? el.backgroundColor : undefined,
    fillStyle: el.fillStyle,
    fillWeight: Math.max(0.7, el.strokeWidth * 0.7),
    hachureGap:
      el.hachureGap && el.hachureGap > 1
        ? el.hachureGap
        : Math.max(2, el.strokeWidth * 4),
    strokeLineDash: strokeDash(el),
    disableMultiStroke: el.roughness <= 0.2,
    preserveVertices: true,
  }
}

function roundedRectD(x: number, y: number, w: number, h: number, radius: number) {
  const r = Math.max(0, Math.min(radius, w / 2, h / 2))
  if (r <= 0.5) return `M ${x} ${y} L ${x + w} ${y} L ${x + w} ${y + h} L ${x} ${y + h} Z`
  const k = r * 0.45
  return [
    `M ${x + r} ${y}`,
    `L ${x + w - r} ${y}`,
    `C ${x + w - r + k} ${y} ${x + w} ${y + r - k} ${x + w} ${y + r}`,
    `L ${x + w} ${y + h - r}`,
    `C ${x + w} ${y + h - r + k} ${x + w - r + k} ${y + h} ${x + w - r} ${y + h}`,
    `L ${x + r} ${y + h}`,
    `C ${x + r - k} ${y + h} ${x} ${y + h - r + k} ${x} ${y + h - r}`,
    `L ${x} ${y + r}`,
    `C ${x} ${y + r - k} ${x + r - k} ${y} ${x + r} ${y}`,
    'Z',
  ].join(' ')
}

function pathsMarkup(paths: RenderPath[]) {
  return paths
    .map(
      (path) =>
        `<path d="${path.d}" fill="${path.fill && path.fill !== 'none' ? path.fill : 'none'}" stroke="${path.stroke && path.stroke !== 'none' ? path.stroke : 'none'}" stroke-width="${path.strokeWidth ?? 0}" stroke-linecap="round" stroke-linejoin="round" />`,
    )
    .join('')
}

function arrowheadPaths(el: SceneElement, points: Point[]): RenderPath[] {
  if (points.length < 2) return []
  const paths: RenderPath[] = []
  const size = 9 + el.strokeWidth * 3.2
  const heads: Array<{ kind: SceneElement['startArrowhead']; tip: Point; from: Point }> = []
  if (el.endArrowhead && el.endArrowhead !== 'none') {
    heads.push({ kind: el.endArrowhead, tip: points[points.length - 1]!, from: points[points.length - 2]! })
  }
  if (el.startArrowhead && el.startArrowhead !== 'none') {
    heads.push({ kind: el.startArrowhead, tip: points[0]!, from: points[1]! })
  }
  for (const head of heads) {
    const angle = Math.atan2(head.tip.y - head.from.y, head.tip.x - head.from.x)
    if (head.kind === 'triangle') {
      const a = size * 1.5
      paths.push({
        d: `M ${head.tip.x} ${head.tip.y} L ${head.tip.x - Math.cos(angle - 0.42) * a} ${head.tip.y - Math.sin(angle - 0.42) * a} L ${head.tip.x - Math.cos(angle + 0.42) * a} ${head.tip.y - Math.sin(angle + 0.42) * a} Z`,
        fill: el.strokeColor,
      })
    } else if (head.kind === 'dot') {
      paths.push({
        d: `M ${head.tip.x} ${head.tip.y} m ${-size * 0.45} 0 a ${size * 0.45} ${size * 0.45} 0 1 0 ${size * 0.9} 0 a ${size * 0.45} ${size * 0.45} 0 1 0 ${-size * 0.9} 0`,
        fill: el.strokeColor,
      })
    } else if (head.kind === 'bar') {
      const x1 = head.tip.x + Math.cos(angle + Math.PI / 2) * size * 0.75
      const y1 = head.tip.y + Math.sin(angle + Math.PI / 2) * size * 0.75
      const x2 = head.tip.x + Math.cos(angle - Math.PI / 2) * size * 0.75
      const y2 = head.tip.y + Math.sin(angle - Math.PI / 2) * size * 0.75
      paths.push({ d: `M ${x1} ${y1} L ${x2} ${y2}`, stroke: el.strokeColor, strokeWidth: el.strokeWidth })
    } else {
      const a = size * 1.7
      paths.push({
        d: `M ${head.tip.x - Math.cos(angle - 0.45) * a} ${head.tip.y - Math.sin(angle - 0.45) * a} L ${head.tip.x} ${head.tip.y} L ${head.tip.x - Math.cos(angle + 0.45) * a} ${head.tip.y - Math.sin(angle + 0.45) * a}`,
        stroke: el.strokeColor,
        strokeWidth: Math.max(1, el.strokeWidth * 1.1),
      })
    }
  }
  return paths
}

function freehandPath(el: SceneElement): string {
  const points = (el.points ?? []).map((point) => [point.x, point.y])
  if (points.length < 2) return ''
  const outline = getStroke(points, {
    size: Math.max(2, el.strokeWidth * 2.4),
    thinning: 0.55,
    smoothing: 0.62,
    streamline: 0.5,
    simulatePressure: true,
    last: true,
  })
  if (!outline.length) return ''
  const first = outline[0]!
  let d = `M ${first[0]!.toFixed(2)} ${first[1]!.toFixed(2)}`
  for (let i = 1; i < outline.length; i++) {
    const a = outline[i]!
    const b = outline[(i + 1) % outline.length]!
    d += ` Q ${a[0]!.toFixed(2)} ${a[1]!.toFixed(2)} ${((a[0]! + b[0]!) / 2).toFixed(2)} ${((a[1]! + b[1]!) / 2).toFixed(2)}`
  }
  return `${d} Z`
}

function elementSignature(el: SceneElement) {
  const points = el.points?.length
    ? el.points.map((point) => `${point.x.toFixed(1)},${point.y.toFixed(1)}`).join(' ')
    : ''
  return [
    el.type,
    el.width.toFixed(2),
    el.height.toFixed(2),
    el.seed,
    el.roughness,
    el.fillStyle,
    el.backgroundColor,
    el.strokeColor,
    el.strokeWidth,
    el.strokeStyle,
    el.roundness ?? 0,
    el.hachureGap ?? 0,
    el.startArrowhead ?? '',
    el.endArrowhead ?? '',
    el.arrowType ?? 'sharp',
    points,
  ].join('|')
}

function shapeMarkup(el: SceneElement): string {
  const signature = elementSignature(el)
  const key = `${el.id}:${signature}`
  const cached = roughCache.get(key)
  if (cached !== undefined) return cached
  const options = roughOptions(el) as never
  const width = Math.max(1, Math.abs(el.width))
  const height = Math.max(1, Math.abs(el.height))
  let paths: RenderPath[] = []
  if (el.type === 'rectangle') {
    const icon =
      el.roundness && el.roundness > 0
        ? generator.path(roundedRectD(0, 0, width, height, Math.min(width, height) * 0.22 * el.roundness), options)
        : generator.rectangle(0, 0, width, height, options)
    paths = generator.toPaths(icon) as RenderPath[]
  } else if (el.type === 'diamond') {
    const diamond = generator.polygon(
      [
        [width / 2, 0],
        [width, height / 2],
        [width / 2, height],
        [0, height / 2],
      ],
      options,
    )
    paths = generator.toPaths(diamond) as RenderPath[]
  } else if (el.type === 'ellipse') {
    const ellipse = generator.ellipse(width / 2, height / 2, width, height, options)
    paths = generator.toPaths(ellipse) as RenderPath[]
  } else if (el.type === 'arrow' || el.type === 'line') {
    const points = routePoints(el)
    if (points.length >= 2) {
      const line = generator.linearPath(
        points.map((point) => [point.x, point.y] as [number, number]),
        options,
      )
      paths = generator.toPaths(line) as RenderPath[]
      if (el.type === 'arrow') paths = [...paths, ...arrowheadPaths(el, points)]
    }
  } else if (el.type === 'freedraw') {
    const d = freehandPath(el)
    if (d) paths = [{ d, fill: el.strokeColor }]
  }
  const markup = pathsMarkup(paths)
  if (roughCache.size > ROUGH_CACHE_LIMIT) roughCache.clear()
  roughCache.set(key, markup)
  return markup
}

type TextLike = Pick<
  SceneElement,
  | 'fontFamily'
  | 'fontSize'
  | 'fontWeight'
  | 'fontStyle'
  | 'letterSpacing'
  | 'lineHeight'
  | 'textAlign'
  | 'verticalAlign'
>

export function textLayout(
  text: string,
  width: number,
  el: TextLike,
): { lines: string[]; fontSize: number; lineHeight: number; height: number; width: number } {
  const fontSize = el.fontSize ?? 20
  const lineHeight = fontSize * (el.lineHeight ?? DEFAULT_LINE_HEIGHT)
  const lines = wrapText(text, width, el)
  return {
    lines,
    fontSize,
    lineHeight,
    height: lines.length * lineHeight,
    width: Math.min(
      width,
      Math.max(0, ...lines.map((line) => measureText(line, el))),
    ),
  }
}

export function textBlockSvg(
  text: string,
  box: { x: number; y: number; width: number; height: number },
  el: SceneElement,
): string {
  if (!text.trim()) return ''
  const layout = textLayout(text, box.width, el)
  const anchor = el.textAlign === 'center' ? 'middle' : el.textAlign === 'right' ? 'end' : 'start'
  const tx = anchor === 'middle' ? box.x + box.width / 2 : anchor === 'end' ? box.x + box.width : box.x
  let startY = box.y + layout.fontSize
  if (el.verticalAlign === 'middle') startY = box.y + (box.height - layout.height) / 2 + layout.fontSize
  if (el.verticalAlign === 'bottom') startY = box.y + box.height - layout.height + layout.fontSize
  const tspans = layout.lines
    .map(
      (line, index) =>
        `<tspan x="${tx.toFixed(2)}" y="${(startY + index * layout.lineHeight).toFixed(2)}">${escapeXml(line) || ' '}</tspan>`,
    )
    .join('')
  return `<text font-family="${escapeXml(fontStack(el.fontFamily))}" font-size="${layout.fontSize}" font-weight="${el.fontWeight === 'bold' ? 700 : 400}" font-style="${el.fontStyle === 'italic' ? 'italic' : 'normal'}" letter-spacing="${letterSpacingOf(el)}" fill="${el.strokeColor}" text-anchor="${anchor}">${tspans}</text>`
}

export function renderElement(el: SceneElement): string {
  const bounds = elementBounds(el)
  const opacity = el.opacity / 100
  // Point based shapes keep their points relative to el.x/el.y. Their bounds
  // can start above or left of that origin, so translating by the bounds
  // would shift the drawing away from its own points.
  const transform =
    el.points && el.points.length ? `translate(${el.x} ${el.y})` : `translate(${bounds.x} ${bounds.y})`

  if (el.type === 'image' && el.imageUrl) {
    return `<image href="${escapeXml(el.imageUrl)}" x="${bounds.x}" y="${bounds.y}" width="${el.width}" height="${el.height}" opacity="${opacity}" preserveAspectRatio="none" />`
  }

  if (el.type === 'embed') {
    const label = el.embedUrl || el.text || 'Web embed'
    return `<g opacity="${opacity}"><rect x="${bounds.x}" y="${bounds.y}" width="${el.width}" height="${el.height}" rx="10" fill="#ffffff" stroke="#b7bdf8" stroke-width="1.5" /><text x="${bounds.x + 16}" y="${bounds.y + 30}" font-family="${escapeXml(fontStack('inter'))}" font-size="13" fill="#6b7280">${escapeXml(label)}</text></g>`
  }

  if (el.type === 'frame') {
    const stroke = el.strokeColor === '#1e1e1e' ? '#8f9c95' : el.strokeColor
    return `<g opacity="${opacity}"><rect x="${bounds.x}" y="${bounds.y}" width="${el.width}" height="${el.height}" fill="${hasFill(el) ? el.backgroundColor : 'none'}" stroke="${stroke}" stroke-width="1.5" stroke-dasharray="6 5" rx="4" />${textBlockSvg(
      el.text || 'Frame',
      { x: bounds.x + 10, y: bounds.y - (el.fontSize ?? 14) * 1.6, width: Math.max(bounds.width, 120), height: (el.fontSize ?? 14) * 1.5 },
      { ...el, fontSize: el.fontSize ?? 14, fontFamily: el.fontFamily ?? 'inter', textAlign: 'left', verticalAlign: 'top', lineHeight: 1.2 },
    )}</g>`
  }

  if (el.type === 'text') {
    const layout = textLayout(el.text ?? '', Math.max(bounds.width, (el.fontSize ?? 20) * 2), el)
    return `<g opacity="${opacity}">${textBlockSvg(
      el.text ?? '',
      {
        x: bounds.x,
        y: bounds.y,
        width: Math.max(bounds.width, layout.width),
        height: Math.max(bounds.height, layout.height),
      },
      { ...el, textAlign: el.textAlign ?? 'left' },
    )}</g>`
  }

  if (el.type === 'freedraw') {
    const markup = shapeMarkup(el)
    if (!markup) return ''
    return `<g opacity="${opacity}" transform="${transform}">${markup}</g>`
  }

  if (el.type === 'arrow' || el.type === 'line') {
    const markup = shapeMarkup(el)
    if (!markup) return ''
    return `<g opacity="${opacity}" transform="${transform}">${markup}</g>`
  }

  if (el.type === 'stickynote') {
    const label = el.text?.trim()
    const labelSvg = label
      ? textBlockSvg(label, { x: 12, y: 12, width: Math.max(el.width - 24, 20), height: Math.max(el.height - 24, 20) }, {
          ...el,
          textAlign: el.textAlign ?? 'center',
          verticalAlign: el.verticalAlign ?? 'middle',
        })
      : ''
    return `<g opacity="${opacity}" transform="${transform}"><rect x="0" y="0" width="${el.width}" height="${el.height}" rx="6" fill="${hasFill(el) ? el.backgroundColor : '#ffec99'}" stroke="${el.strokeColor}" stroke-width="1" />${labelSvg}</g>`
  }

  if (el.type === 'rectangle' || el.type === 'diamond' || el.type === 'ellipse') {
    const markup = shapeMarkup(el)
    const label = el.text?.trim()
    const labelSvg = label
      ? textBlockSvg(label, { x: 12, y: 8, width: Math.max(el.width - 24, 20), height: Math.max(el.height - 16, 20) }, {
          ...el,
          textAlign: el.textAlign ?? 'center',
          verticalAlign: el.verticalAlign ?? 'middle',
        })
      : ''
    return `<g opacity="${opacity}" transform="${transform}">${markup}${labelSvg}</g>`
  }

  return ''
}

export function renderSceneSvg(
  elements: SceneElement[],
  options: { background: string; pad?: number; width?: number; height?: number; grid?: boolean },
): { svg: string; width: number; height: number; offsetX: number; offsetY: number } {
  const pad = options.pad ?? 32
  const bounds = boundsOf(elements)
  const offsetX = bounds ? bounds.x - pad : 0
  const offsetY = bounds ? bounds.y - pad : 0
  const width = options.width ?? Math.max(1, Math.ceil((bounds?.width ?? 1) + pad * 2))
  const height = options.height ?? Math.max(1, Math.ceil((bounds?.height ?? 1) + pad * 2))
  let grid = ''
  if (options.grid) {
    const size = 20
    const lines: string[] = []
    for (let x = 0; x <= width; x += size) lines.push(`M ${x} 0 L ${x} ${height}`)
    for (let y = 0; y <= height; y += size) lines.push(`M 0 ${y} L ${width} ${y}`)
    grid = `<path d="${lines.join(' ')}" stroke="#e9e6df" stroke-width="1" fill="none" />`
  }
  const body = elements.map(renderElement).join('')
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <rect width="${width}" height="${height}" fill="${options.background}" />
  ${grid}
  <g transform="translate(${-offsetX} ${-offsetY})">${body}</g>
</svg>`
  return { svg, width, height, offsetX, offsetY }
}

export function svgToDataUrl(svg: string) {
  return `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(svg)))}`
}

/** Draw elements straight to a canvas. This keeps web fonts correct in PNG and PDF. */
export async function renderSceneToCanvas(
  elements: SceneElement[],
  background: string,
  scale = 2,
  padding = 32,
): Promise<HTMLCanvasElement> {
  const bounds = boundsOf(elements)
  const width = Math.max(1, (bounds?.width ?? 1) + padding * 2)
  const height = Math.max(1, (bounds?.height ?? 1) + padding * 2)
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width * scale))
  canvas.height = Math.max(1, Math.round(height * scale))
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas is not available.')
  ctx.scale(scale, scale)
  ctx.fillStyle = background
  ctx.fillRect(0, 0, width, height)
  ctx.translate(-(bounds?.x ?? 0) + padding, -(bounds?.y ?? 0) + padding)

  const images = new Map<string, HTMLImageElement>()
  await Promise.all(
    elements
      .filter((el) => el.type === 'image' && el.imageUrl)
      .map(
        (el) =>
          new Promise<void>((resolve) => {
            const image = new Image()
            image.onload = () => {
              images.set(el.id, image)
              resolve()
            }
            image.onerror = () => resolve()
            image.src = el.imageUrl!
          }),
      ),
  )

  for (const el of elements) drawElementOnCanvas(ctx, el, images)
  return canvas
}

function setCanvasFont(ctx: CanvasRenderingContext2D, el: SceneElement) {
  ctx.font = fontCss(el)
  ctx.fillStyle = el.strokeColor
  ctx.textBaseline = 'alphabetic'
  if ('letterSpacing' in ctx) {
    ;(ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = `${letterSpacingOf(el)}px`
  }
}

function drawTextOnCanvas(
  ctx: CanvasRenderingContext2D,
  text: string,
  box: { x: number; y: number; width: number; height: number },
  el: SceneElement,
) {
  if (!text.trim()) return
  const layout = textLayout(text, box.width, el)
  setCanvasFont(ctx, el)
  const anchor = el.textAlign === 'center' ? 'center' : el.textAlign === 'right' ? 'right' : 'left'
  ctx.textAlign = anchor
  const tx = anchor === 'center' ? box.x + box.width / 2 : anchor === 'right' ? box.x + box.width : box.x
  let startY = box.y + layout.fontSize
  if (el.verticalAlign === 'middle') startY = box.y + (box.height - layout.height) / 2 + layout.fontSize
  if (el.verticalAlign === 'bottom') startY = box.y + box.height - layout.height + layout.fontSize
  layout.lines.forEach((line, index) => {
    ctx.fillText(line, tx, startY + index * layout.lineHeight)
  })
}

function drawElementOnCanvas(
  ctx: CanvasRenderingContext2D,
  el: SceneElement,
  images: Map<string, HTMLImageElement>,
) {
  const bounds = elementBounds(el)
  ctx.save()
  ctx.globalAlpha = Math.max(0, Math.min(1, el.opacity / 100))
  ctx.translate(bounds.x, bounds.y)

  if (el.type === 'image') {
    const image = images.get(el.id)
    if (image) ctx.drawImage(image, 0, 0, el.width, el.height)
  } else if (el.type === 'embed') {
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, el.width, el.height)
    ctx.strokeStyle = '#b7bdf8'
    ctx.lineWidth = 1.5
    ctx.strokeRect(0, 0, el.width, el.height)
    drawTextOnCanvas(ctx, el.embedUrl || 'Web embed', { x: 16, y: 16, width: Math.max(el.width - 32, 40), height: Math.max(el.height - 32, 20) }, {
      ...el,
      fontSize: 13,
      fontFamily: 'inter',
      textAlign: 'left',
      verticalAlign: 'top',
      lineHeight: 1.2,
    })
  } else if (el.type === 'frame') {
    ctx.strokeStyle = '#8f9c95'
    ctx.lineWidth = 1.5
    ctx.setLineDash([6, 5])
    ctx.strokeRect(0, 0, el.width, el.height)
    ctx.setLineDash([])
    drawTextOnCanvas(ctx, el.text || 'Frame', { x: 10, y: -(el.fontSize ?? 14) * 1.6, width: Math.max(el.width, 120), height: (el.fontSize ?? 14) * 1.5 }, {
      ...el,
      fontSize: el.fontSize ?? 14,
      fontFamily: el.fontFamily ?? 'inter',
      textAlign: 'left',
      verticalAlign: 'top',
      lineHeight: 1.2,
    })
  } else if (el.type === 'text') {
    const layout = textLayout(el.text ?? '', Math.max(el.width, (el.fontSize ?? 20) * 2), el)
    drawTextOnCanvas(
      ctx,
      el.text ?? '',
      { x: 0, y: 0, width: Math.max(el.width, layout.width), height: Math.max(el.height, layout.height) },
      { ...el, textAlign: el.textAlign ?? 'left' },
    )
  } else if (el.type === 'freedraw') {
    const d = freehandPath(el)
    if (d) {
      ctx.fillStyle = el.strokeColor
      ctx.fill(new Path2D(d))
    }
  } else if (el.type === 'arrow' || el.type === 'line') {
    const paths = shapePaths(el)
    for (const path of paths) {
      const shape = new Path2D(path.d)
      if (path.stroke && path.stroke !== 'none') {
        ctx.strokeStyle = path.stroke
        ctx.lineWidth = path.strokeWidth ?? el.strokeWidth
        ctx.lineCap = 'round'
        ctx.lineJoin = 'round'
        ctx.stroke(shape)
      }
      if (path.fill && path.fill !== 'none') {
        ctx.fillStyle = path.fill
        ctx.fill(shape)
      }
    }
  } else {
    for (const path of shapePaths(el)) {
      const shape = new Path2D(path.d)
      if (path.fill && path.fill !== 'none') {
        ctx.fillStyle = path.fill
        ctx.fill(shape)
      }
      if (path.stroke && path.stroke !== 'none') {
        ctx.strokeStyle = path.stroke
        ctx.lineWidth = path.strokeWidth ?? el.strokeWidth
        ctx.stroke(shape)
      }
    }
    if (el.text?.trim()) {
      drawTextOnCanvas(
        ctx,
        el.text,
        { x: 12, y: 8, width: Math.max(el.width - 24, 20), height: Math.max(el.height - 16, 20) },
        { ...el, textAlign: el.textAlign ?? 'center', verticalAlign: el.verticalAlign ?? 'middle' },
      )
    }
  }
  ctx.restore()
}

/** Path data without the SVG wrapper, reused by the canvas renderer. */
function shapePaths(el: SceneElement): RenderPath[] {
  const signature = elementSignature(el)
  const key = `paths:${el.id}:${signature}`
  const cached = pathCache.get(key)
  if (cached) return cached
  const markup = shapeMarkup(el)
  const paths: RenderPath[] = []
  const regex = /<path d="([^"]*)" fill="([^"]*)" stroke="([^"]*)" stroke-width="([^"]*)"/g
  for (const match of markup.matchAll(regex)) {
    paths.push({
      d: match[1]!,
      fill: match[2],
      stroke: match[3],
      strokeWidth: Number(match[4]),
    })
  }
  if (pathCache.size > 4000) pathCache.clear()
  pathCache.set(key, paths)
  return paths
}
export async function sceneToPngBlob(
  elements: SceneElement[],
  background: string,
  scale = 2,
): Promise<Blob> {
  const canvas = await renderSceneToCanvas(elements, background, scale)
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('Could not export PNG.'))),
      'image/png',
    ),
  )
}

export const THUMB_WIDTH = 360
export const THUMB_HEIGHT = 220

/**
 * Draw a card thumbnail. The picture is baked with the current theme's
 * canvas colour, and the dashboard redraws every picture whenever the
 * theme changes, so it always matches the theme on screen. A scene with
 * no shapes gets a soft placeholder instead of an empty picture.
 *
 * `background` must come from the design tokens (canvasBackground() in
 * lib/theme), never from a scene's saved canvas colour — a scene saved
 * in the other theme would bake the wrong background into its card.
 */
export async function sceneThumbnail(
  elements: SceneElement[],
  background: string,
): Promise<string | null> {
  try {
    if (typeof document === 'undefined') return null
    const target = document.createElement('canvas')
    target.width = THUMB_WIDTH
    target.height = THUMB_HEIGHT
    const ctx = target.getContext('2d')
    if (!ctx) return null

    ctx.fillStyle = background
    ctx.fillRect(0, 0, target.width, target.height)

    if (!elements.length) {
      ctx.strokeStyle = isDarkColor(background) ? '#3f3f46' : '#e4e4e7'
      ctx.lineWidth = 3
      ctx.strokeRect(28, 28, target.width - 56, target.height - 56)
      ctx.beginPath()
      ctx.moveTo(28, target.height - 28)
      ctx.lineTo(target.width * 0.42, target.height * 0.46)
      ctx.lineTo(target.width * 0.62, target.height * 0.68)
      ctx.lineTo(target.width * 0.78, target.height * 0.5)
      ctx.lineTo(target.width - 28, target.height - 28)
      ctx.stroke()
      return target.toDataURL('image/png')
    }

    const canvas = await renderSceneToCanvas(contrastElements(elements, background), background, 1, 24)
    const scale = Math.min(target.width / canvas.width, target.height / canvas.height)
    const w = canvas.width * scale
    const h = canvas.height * scale
    ctx.drawImage(canvas, (target.width - w) / 2, (target.height - h) / 2, w, h)
    return target.toDataURL('image/png')
  } catch {
    return null
  }
}

const LIGHT_INK = '#1e1e1e'
const DARK_INK = '#e5e5e5'

/**
 * Swap the default ink colour when it would vanish on the thumbnail
 * background. Other colours the user picked stay as they are.
 */
export function contrastElements(elements: SceneElement[], background: string): SceneElement[] {
  return elements.map((el) => adaptiveInk(el, background))
}

/**
 * Keep the two default inks legible. A filled shape is judged by its own
 * fill, because white ink on a pale blue fill is unreadable. Text and
 * unfilled shapes are judged by the canvas colour behind them.
 */
export function adaptiveInk(el: SceneElement, background: string): SceneElement {
  const stroke = (el.strokeColor || '').toLowerCase()
  if (stroke !== LIGHT_INK && stroke !== DARK_INK) return el
  // A solid fill hides the canvas behind the shape; a hatched fill does not,
  // and its sparse lines must not decide the ink.
  const fill = (el.backgroundColor || '').toLowerCase()
  const solidFill = fill && fill !== 'transparent' && el.fillStyle === 'solid'
  const backdrop = solidFill ? fill : background
  const darkBackdrop = isDarkColor(backdrop)
  if (darkBackdrop && stroke === LIGHT_INK) return { ...el, strokeColor: DARK_INK }
  if (!darkBackdrop && stroke === DARK_INK) return { ...el, strokeColor: LIGHT_INK }
  return el
}

/** True when a hex colour is dark, so the placeholder lines stay visible. */
export function isDarkColor(value: string): boolean {
  const hex = value.trim().replace('#', '')
  const full = hex.length === 3 ? hex.split('').map((c) => c + c).join('') : hex
  if (full.length !== 6) return false
  const r = parseInt(full.slice(0, 2), 16)
  const g = parseInt(full.slice(2, 4), 16)
  const b = parseInt(full.slice(4, 6), 16)
  if ([r, g, b].some((n) => Number.isNaN(n))) return false
  return (r * 299 + g * 587 + b * 114) / 1000 < 128
}

export function download(filename: string, data: Blob | string, type = 'text/plain') {
  const blob = typeof data === 'string' ? new Blob([data], { type }) : data
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 4000)
}
