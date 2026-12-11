import type { Point, SceneElement } from '../../shared/types'

export const VIEW_PADDING = 40

export function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export type Bounds = { x: number; y: number; width: number; height: number }

export function elementBounds(el: SceneElement): Bounds {
  if (el.points && el.points.length) {
    let minX = Infinity
    let minY = Infinity
    let maxX = -Infinity
    let maxY = -Infinity
    for (const p of el.points) {
      minX = Math.min(minX, p.x)
      minY = Math.min(minY, p.y)
      maxX = Math.max(maxX, p.x)
      maxY = Math.max(maxY, p.y)
    }
    const x = el.x + minX
    const y = el.y + minY
    return { x, y, width: Math.max(maxX - minX, 1), height: Math.max(maxY - minY, 1) }
  }
  return {
    x: Math.min(el.x, el.x + el.width),
    y: Math.min(el.y, el.y + el.height),
    width: Math.abs(el.width) || 1,
    height: Math.abs(el.height) || 1,
  }
}

export function boundsOf(elements: SceneElement[]): Bounds | null {
  if (!elements.length) return null
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const el of elements) {
    const b = elementBounds(el)
    minX = Math.min(minX, b.x)
    minY = Math.min(minY, b.y)
    maxX = Math.max(maxX, b.x + b.width)
    maxY = Math.max(maxY, b.y + b.height)
  }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY }
}

export function pointInBounds(point: Point, b: Bounds, pad = 0) {
  return (
    point.x >= b.x - pad &&
    point.x <= b.x + b.width + pad &&
    point.y >= b.y - pad &&
    point.y <= b.y + b.height + pad
  )
}

export function distanceToSegment(p: Point, a: Point, b: Point) {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const length = dx * dx + dy * dy
  if (!length) return Math.hypot(p.x - a.x, p.y - a.y)
  let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / length
  t = Math.max(0, Math.min(1, t))
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy))
}

export function hitElement(el: SceneElement, point: Point, zoom = 1): boolean {
  const pad = Math.max(8, 10 / zoom)
  if (el.type === 'line' || el.type === 'arrow' || el.type === 'freedraw') {
    const points = (el.points ?? []).map((p) => ({ x: el.x + p.x, y: el.y + p.y }))
    if (points.length < 2) return false
    for (let i = 1; i < points.length; i++) {
      if (distanceToSegment(point, points[i - 1]!, points[i]!) < pad + el.strokeWidth)
        return true
    }
    return false
  }
  return pointInBounds(point, elementBounds(el), pad / 2)
}

export function elementAt(elements: SceneElement[], point: Point, zoom = 1) {
  for (let i = elements.length - 1; i >= 0; i--) {
    const el = elements[i]!
    if (!el.locked && hitElement(el, point, zoom)) return el
  }
  return null
}

export function elementsInBounds(elements: SceneElement[], box: Bounds) {
  return elements.filter((el) => {
    const b = elementBounds(el)
    return (
      b.x + b.width >= box.x &&
      b.x <= box.x + box.width &&
      b.y + b.height >= box.y &&
      b.y <= box.y + box.height
    )
  })
}

export function moveElement(el: SceneElement, dx: number, dy: number): SceneElement {
  return {
    ...el,
    x: el.x + dx,
    y: el.y + dy,
    updatedAt: Date.now(),
    version: el.version + 1,
  }
}

export type Handle =
  | 'nw'
  | 'n'
  | 'ne'
  | 'e'
  | 'se'
  | 's'
  | 'sw'
  | 'w'
  | 'start'
  | 'end'

export function handleAt(bounds: Bounds, point: Point, zoom: number): Handle | null {
  const r = 8 / zoom
  const spots: Array<[Handle, number, number]> = [
    ['nw', bounds.x, bounds.y],
    ['n', bounds.x + bounds.width / 2, bounds.y],
    ['ne', bounds.x + bounds.width, bounds.y],
    ['e', bounds.x + bounds.width, bounds.y + bounds.height / 2],
    ['se', bounds.x + bounds.width, bounds.y + bounds.height],
    ['s', bounds.x + bounds.width / 2, bounds.y + bounds.height],
    ['sw', bounds.x, bounds.y + bounds.height],
    ['w', bounds.x, bounds.y + bounds.height / 2],
  ]
  for (const [name, x, y] of spots) {
    if (Math.abs(point.x - x) <= r && Math.abs(point.y - y) <= r) return name
  }
  return null
}

export function resizeElement(
  el: SceneElement,
  handle: Handle,
  dx: number,
  dy: number,
  keepAspect: boolean,
): SceneElement {
  const b = elementBounds(el)
  let x = b.x
  let y = b.y
  let width = b.width
  let height = b.height
  if (handle.includes('w')) {
    x += dx
    width -= dx
  }
  if (handle.includes('e')) width += dx
  if (handle.includes('n')) {
    y += dy
    height -= dy
  }
  if (handle.includes('s')) height += dy
  const min = 4
  if (width < min) {
    if (handle.includes('w')) x = b.x + b.width - min
    width = min
  }
  if (height < min) {
    if (handle.includes('n')) y = b.y + b.height - min
    height = min
  }
  if (keepAspect && b.width > 0 && b.height > 0) {
    const ratio = b.width / b.height
    if (handle === 'nw' || handle === 'ne' || handle === 'se' || handle === 'sw') {
      if (Math.abs(dx) > Math.abs(dy)) height = width / ratio
      else width = height * ratio
      if (handle.includes('w')) x = b.x + b.width - width
      if (handle.includes('n')) y = b.y + b.height - height
    }
  }
  if (el.points && el.points.length) {
    const scaleX = width / (b.width || 1)
    const scaleY = height / (b.height || 1)
    return {
      ...el,
      x,
      y,
      width,
      height,
      points: el.points.map((p) => ({
        x: p.x * scaleX,
        y: p.y * scaleY,
      })),
      updatedAt: Date.now(),
      version: el.version + 1,
    }
  }
  return { ...el, x, y, width, height, updatedAt: Date.now(), version: el.version + 1 }
}

export function resizeArrowPoint(
  el: SceneElement,
  which: 'start' | 'end',
  point: Point,
): SceneElement {
  const points = el.points ?? []
  if (points.length < 2) return el
  // Keep the bend points between the two ends. Rebuilding a two point list
  // here used to throw away every corner of a multi-point arrow.
  const next = points.map((p, index) => {
    if (index === 0) return which === 'start' ? { x: point.x - el.x, y: point.y - el.y } : p
    if (index === points.length - 1) return which === 'end' ? { x: point.x - el.x, y: point.y - el.y } : p
    return p
  })
  return {
    ...el,
    points: next,
    updatedAt: Date.now(),
    version: el.version + 1,
  }
}

export function normalizeBox(x1: number, y1: number, x2: number, y2: number) {
  return {
    x: Math.min(x1, x2),
    y: Math.min(y1, y2),
    width: Math.abs(x2 - x1),
    height: Math.abs(y2 - y1),
  }
}

export function snapToGrid(value: number, grid: number | null) {
  return grid && grid > 1 ? Math.round(value / grid) * grid : value
}

export function shapeCenter(el: SceneElement): Point {
  const b = elementBounds(el)
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 }
}

export function nearestShape(
  elements: SceneElement[],
  point: Point,
  excludeId?: string,
): { element: SceneElement; point: Point } | null {
  let best: { element: SceneElement; point: Point; distance: number } | null = null
  for (const el of elements) {
    if (el.id === excludeId) continue
    if (el.type === 'freedraw' || el.type === 'line' || el.type === 'arrow' || el.type === 'text')
      continue
    const b = elementBounds(el)
    const pad = 24
    const inside =
      point.x >= b.x - pad &&
      point.x <= b.x + b.width + pad &&
      point.y >= b.y - pad &&
      point.y <= b.y + b.height + pad
    if (!inside) continue
    const center = shapeCenter(el)
    const distance = Math.hypot(center.x - point.x, center.y - point.y)
    if (!best || distance < best.distance)
      best = { element: el, point: center, distance }
  }
  return best ? { element: best.element, point: best.point } : null
}

export function zoomAt(
  scroll: Point,
  zoom: number,
  nextZoom: number,
  screenPoint: Point,
): { scroll: Point; zoom: number } {
  const world = { x: screenPoint.x / zoom + scroll.x, y: screenPoint.y / zoom + scroll.y }
  const clamped = Math.min(8, Math.max(0.1, nextZoom))
  return {
    zoom: clamped,
    scroll: { x: world.x - screenPoint.x / clamped, y: world.y - screenPoint.y / clamped },
  }
}
