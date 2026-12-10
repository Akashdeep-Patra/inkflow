import type { Point, SceneElement } from '../../shared/types'
import { elementBounds, type Bounds } from './geometry'
import { newElement } from './factory'

type DiagramNode = { id: string; label: string; shape: 'rect' | 'diamond' | 'ellipse' | 'round' }
type DiagramEdge = { from: string; to: string; label?: string; arrow: boolean; dashed: boolean }

const NODE_PATTERN =
  /([A-Za-z0-9_.-]+)\s*(?:\[([^\]]*)\]|\(([^)]*)\)|\{([^}]*)\}|\(\(([^)]*)\)\))?/g

export function parseMermaid(source: string): SceneElement[] {
  const lines = source
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('%%'))
  const direction = lines[0]?.match(/^(?:graph|flowchart)\s+(TD|TB|LR|RL|BT)/i)?.[1] ?? 'TD'
  const nodes = new Map<string, DiagramNode>()
  const edges: DiagramEdge[] = []
  const addNode = (id: string, label?: string, shape?: DiagramNode['shape']) => {
    const clean = id.trim()
    if (!clean) return
    const existing = nodes.get(clean)
    const text = (label ?? '').replace(/^["']|["']$/g, '')
    if (!existing) nodes.set(clean, { id: clean, label: text || clean, shape: shape ?? 'rect' })
    else if (text) existing.label = text
  }
  const shapeFor = (source2: string): DiagramNode['shape'] => {
    if (source2.includes('{')) return 'diamond'
    if (source2.includes('((')) return 'ellipse'
    if (source2.includes('(')) return 'round'
    return 'rect'
  }
  for (const line of lines.slice(1)) {
    if (/^(subgraph|end|classDef|class|style|click|linkStyle)\b/i.test(line)) continue
    const parts = line.split(
      /(-{1,2}>{1,2}|-{2,3}|={1,3}>|\.{1,2}->|--x|--o|~~~)\s*/,
    )
    if (parts.length >= 3) {
      for (let i = 0; i < parts.length; i += 2) {
        const raw = parts[i]?.trim() ?? ''
        const connector = parts[i + 1] ?? ''
        const label = connector.includes('|') ? undefined : undefined
        let text = raw
        let shape: DiagramNode['shape'] = 'rect'
        const match = raw.match(/^([A-Za-z0-9_.-]+)\s*(.*)$/)
        if (match) {
          text = match[1]!
          const rest = match[2] ?? ''
          if (rest) {
            shape = shapeFor(rest)
            const inner = rest.replace(/^[\[({]+/, '').replace(/[\]})]+$/, '').replace(/^"|"$/g, '')
            addNode(text, inner || text, shape)
          } else addNode(text)
        }
        if (connector && i + 2 < parts.length + 1) {
          const nextRaw = parts[i + 2]?.trim() ?? ''
          const nextMatch = nextRaw.match(/^([A-Za-z0-9_.-]+)\s*(.*)$/)
          if (nextMatch) {
            const to = nextMatch[1]!
            const rest = nextMatch[2] ?? ''
            const edgeLabel = connector.match(/\|([^|]*)\|/)?.[1]
            if (rest) {
              const shapeNext = shapeFor(rest)
              const inner = rest.replace(/^[\[({]+/, '').replace(/[\]})]+$/, '').replace(/^"|"$/g, '')
              addNode(to, inner || to, shapeNext)
            } else addNode(to)
            if (text && to) {
              edges.push({
                from: text,
                to,
                label: edgeLabel?.trim(),
                arrow: connector.includes('>') || connector.includes('x'),
                dashed: connector.includes('.'),
              })
            }
          }
        }
      }
    } else {
      for (const match of line.matchAll(NODE_PATTERN)) {
        addNode(match[1]!, match[2] ?? match[3] ?? match[4] ?? match[5], 'rect')
      }
    }
  }
  return layoutDiagram(nodes, edges, direction)
}

function edgePoint(box: Bounds, center: Point, toward: Point) {
  const dx = toward.x - center.x
  const dy = toward.y - center.y
  if (!dx && !dy) return center
  const sx = dx ? box.width / 2 / Math.abs(dx) : Number.POSITIVE_INFINITY
  const sy = dy ? box.height / 2 / Math.abs(dy) : Number.POSITIVE_INFINITY
  const t = Math.min(sx, sy)
  return { x: center.x + dx * t, y: center.y + dy * t }
}

function layoutDiagram(
  nodes: Map<string, DiagramNode>,
  edges: DiagramEdge[],
  direction: string,
): SceneElement[] {
  const list = [...nodes.values()]
  if (!list.length) return []
  const rank = new Map<string, number>()
  list.forEach((node) => rank.set(node.id, 0))
  for (let pass = 0; pass < list.length; pass++) {
    for (const edge of edges) {
      const from = rank.get(edge.from) ?? 0
      const to = rank.get(edge.to) ?? 0
      if (to <= from) rank.set(edge.to, from + 1)
    }
  }
  const columns = new Map<number, DiagramNode[]>()
  list.forEach((node) => {
    const level = rank.get(node.id) ?? 0
    columns.set(level, [...(columns.get(level) ?? []), node])
  })
  const horizontal = direction === 'LR' || direction === 'RL'
  const nodeWidth = 190
  const nodeHeight = 84
  const gapMain = 110
  const gapCross = 40
  const vertical = new Map<string, { x: number; y: number }>()
  let position = 0
  for (const [level, column] of [...columns.entries()].sort((a, b) => a[0] - b[0])) {
    const cross = column.length
    column.forEach((node, index) => {
      const x = horizontal ? position * (nodeWidth + gapMain) : index * (nodeWidth + gapCross)
      const y = horizontal ? index * (nodeHeight + gapCross) : position * (nodeHeight + gapMain)
      vertical.set(node.id, { x: 80 + x, y: 100 + y })
    })
    position += Math.max(1, Math.ceil(cross / 1))
  }
  const elements: SceneElement[] = []
  const shapes = new Map<string, SceneElement>()
  for (const node of list) {
    const spot = vertical.get(node.id) ?? { x: 80, y: 100 }
    const shape = newElement(
      node.shape === 'diamond' ? 'diamond' : node.shape === 'ellipse' ? 'ellipse' : 'rectangle',
      {
        x: spot.x,
        y: spot.y,
        width: nodeWidth,
        height: nodeHeight,
        text: node.label,
        backgroundColor: node.shape === 'diamond' ? '#ffec99' : '#a5d8ff',
        fillStyle: 'solid',
        fontSize: 16,
      },
    )
    shapes.set(node.id, shape)
    elements.push(shape)
  }
  for (const edge of edges) {
    const a = shapes.get(edge.from)
    const b = shapes.get(edge.to)
    if (!a || !b) continue
    const ab = elementBounds(a)
    const bb = elementBounds(b)
    const aCenter = { x: ab.x + ab.width / 2, y: ab.y + ab.height / 2 }
    const bCenter = { x: bb.x + bb.width / 2, y: bb.y + bb.height / 2 }
    const start = edgePoint(ab, aCenter, bCenter)
    const end = edgePoint(bb, bCenter, aCenter)
    const dx = end.x - start.x
    const dy = end.y - start.y
    const x = start.x
    const y = start.y
    const arrow = newElement('arrow', {
      x,
      y,
      points: [
        { x: 0, y: 0 },
        { x: dx, y: dy },
      ],
      width: Math.abs(dx),
      height: Math.abs(dy),
      startBinding: a.id,
      endBinding: b.id,
      strokeStyle: edge.dashed ? 'dashed' : 'solid',
      endArrowhead: edge.arrow ? 'arrow' : 'none',
    })
    elements.push(arrow)
    if (edge.label) {
      elements.push(
        newElement('text', {
          x: (start.x + end.x) / 2 - 50,
          y: (start.y + end.y) / 2 - 30,
          width: 120,
          height: 26,
          text: edge.label,
          fontSize: 14,
          strokeColor: '#868e96',
        }),
      )
    }
  }
  return elements
}

export function textToDiagram(prompt: string): SceneElement[] {
  const text = prompt.trim()
  if (!text) return []
  const arrowPairs: Array<[string, string]> = []
  const lines = text.split(/[.\n;]/).map((line) => line.trim()).filter(Boolean)
  for (const line of lines) {
    const chain = line.split(/\s*(?:->|→|then|leads to|to)\s*/i).map((part) => part.trim()).filter(Boolean)
    for (let i = 1; i < chain.length; i++) arrowPairs.push([chain[i - 1]!, chain[i]!])
  }
  if (!arrowPairs.length) {
    const steps = lines.length > 1 ? lines : text.split(/,| and /i).map((step) => step.trim()).filter(Boolean)
    for (let i = 1; i < steps.length; i++) arrowPairs.push([steps[i - 1]!, steps[i]!])
  }
  if (!arrowPairs.length) {
    const node = newElement('rectangle', {
      x: 100,
      y: 100,
      width: 320,
      height: 100,
      text: text.slice(0, 90),
      backgroundColor: '#a5d8ff',
      fillStyle: 'solid',
    })
    return [node]
  }
  const nodes = new Map<string, DiagramNode>()
  const edges: DiagramEdge[] = []
  arrowPairs.forEach(([from, to]) => {
    if (!nodes.has(from)) nodes.set(from, { id: from, label: from, shape: 'round' })
    if (!nodes.has(to)) nodes.set(to, { id: to, label: to, shape: 'rect' })
    edges.push({ from, to, arrow: true, dashed: false })
  })
  const elements = layoutDiagram(nodes, edges, 'LR')
  return elements
}

export function wireframeToCode(elements: SceneElement[]): string {
  if (!elements.length) return '<!-- Select a frame or some shapes first. -->'
  const bounds = elements.reduce(
    (acc, el) => {
      const b = elementBounds(el)
      return {
        x: Math.min(acc.x, b.x),
        y: Math.min(acc.y, b.y),
        right: Math.max(acc.right, b.x + b.width),
        bottom: Math.max(acc.bottom, b.y + b.height),
      }
    },
    { x: Infinity, y: Infinity, right: -Infinity, bottom: -Infinity },
  )
  const width = Math.round(bounds.right - bounds.x)
  const height = Math.round(bounds.bottom - bounds.y)
  const items = elements
    .filter((el) => el.type !== 'arrow' && el.type !== 'line')
    .map((el) => {
      const b = elementBounds(el)
      const left = Math.round(b.x - bounds.x)
      const top = Math.round(b.y - bounds.y)
      const label = (el.text || '').replace(/[<>&]/g, '')
      const radius = el.type === 'ellipse' ? '50%' : el.type === 'diamond' ? '8px' : '8px'
      return `      <div class="el ${el.type}" style="left:${left}px;top:${top}px;width:${Math.round(b.width)}px;height:${Math.round(b.height)}px;border-radius:${radius}">${label ? `<span>${label}</span>` : ''}</div>`
    })
    .join('\n')
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Prototype</title>
  <style>
    body { margin: 0; font-family: system-ui, sans-serif; background: #f8f8f6; display: grid; place-items: center; min-height: 100vh; }
    .canvas { position: relative; width: ${width}px; height: ${height}px; background: #fff; border: 1px solid #e3e3df; border-radius: 12px; box-shadow: 0 8px 30px rgba(0,0,0,.06); }
    .el { position: absolute; border: 1.5px solid #2b2b2b; background: #fff; display: flex; align-items: center; justify-content: center; font-size: 14px; }
    .el.rectangle { background: #f4f7ff; }
    .el.text { border: 0; background: transparent; justify-content: flex-start; align-items: flex-start; font-size: 18px; font-weight: 600; }
    .el.diamond { transform: rotate(45deg); }
  </style>
</head>
<body>
  <div class="canvas">
${items}
  </div>
</body>
</html>`
}
