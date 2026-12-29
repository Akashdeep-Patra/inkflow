import type { ElementType, SceneElement } from '../../shared/types'
import { randomUuid } from './ids'

export const STROKE_COLORS = [
  '#1e1e1e',
  '#e03131',
  '#2f9e44',
  '#1971c2',
  '#f08c00',
  '#9c36b5',
  '#0c8599',
  '#868e96',
]

export const BACKGROUND_COLORS = [
  'transparent',
  '#ffc9c9',
  '#b2f2bb',
  '#a5d8ff',
  '#ffec99',
  '#eebefa',
  '#99e9f2',
  '#dee2e6',
]

export const OPACITY_STEPS = [100, 90, 80, 70, 60, 50, 40, 30, 20, 10]

export function newElement(
  type: ElementType,
  overrides: Partial<SceneElement> = {},
): SceneElement {
  const now = Date.now()
  const base: SceneElement = {
    id: randomUuid(),
    type,
    x: 0,
    y: 0,
    width: 160,
    height: 100,
    angle: 0,
    strokeColor: '#1e1e1e',
    backgroundColor: 'transparent',
    fillStyle: 'hachure',
    strokeWidth: 2,
    strokeStyle: 'solid',
    roughness: 1,
    opacity: 100,
    seed: Math.floor(Math.random() * 2 ** 31),
    roundness: type === 'rectangle' ? 0.6 : 0,
    startBinding: null,
    endBinding: null,
    startArrowhead: 'none',
    endArrowhead: type === 'arrow' ? 'arrow' : 'none',
    arrowType: 'sharp',
    text: '',
    fontSize: 20,
    fontFamily: 'caveat',
    fontWeight: 'normal',
    fontStyle: 'normal',
    letterSpacing: 0,
    lineHeight: 1.25,
    hachureGap: 0,
    textAlign: 'center',
    verticalAlign: 'middle',
    points: type === 'freedraw' ? [] : undefined,
    version: 1,
    updatedAt: now,
  }
  if (type === 'text') {
    base.width = 220
    base.height = 30
    base.strokeColor = '#1e1e1e'
    base.textAlign = 'left'
    base.verticalAlign = 'top'
  }
  if (type === 'arrow' || type === 'line') {
    base.points = [
      { x: 0, y: 0 },
      { x: 180, y: 0 },
    ]
    base.width = 180
    base.height = 1
    base.text = ''
  }
  if (type === 'stickynote') {
    base.width = 180
    base.height = 180
    base.backgroundColor = '#ffec99'
    base.fillStyle = 'solid'
    base.text = ''
    base.fontSize = 18
    base.textAlign = 'center'
    base.verticalAlign = 'middle'
    base.roundness = 0.6
  }
  if (type === 'frame') {
    base.width = 420
    base.height = 300
    base.text = 'Frame'
    base.backgroundColor = 'transparent'
    base.roughness = 0
  }
  return { ...base, ...overrides }
}

export function withDefaults(el: SceneElement): SceneElement {
  return { ...newElement(el.type), ...el }
}

export function templateWelcome(): SceneElement[] {
  const title = newElement('text', {
    x: 60,
    y: 60,
    width: 520,
    height: 50,
    text: 'Welcome to your whiteboard',
    fontSize: 36,
    strokeColor: '#1e1e1e',
    textAlign: 'left',
  })
  const subtitle = newElement('text', {
    x: 60,
    y: 120,
    width: 560,
    height: 60,
    text: 'Draw, sketch and plan with your team. Everything stays on this device.',
    fontSize: 18,
    textAlign: 'left',
  })
  const box = newElement('rectangle', {
    x: 70,
    y: 230,
    width: 220,
    height: 110,
    backgroundColor: '#a5d8ff',
    fillStyle: 'solid',
    text: 'Start a diagram',
    fontSize: 20,
  })
  const box2 = newElement('diamond', {
    x: 360,
    y: 220,
    width: 170,
    height: 130,
    backgroundColor: '#ffec99',
    fillStyle: 'hachure',
    text: 'Share it',
  })
  const arrow = newElement('arrow', {
    x: 290,
    y: 285,
    points: [
      { x: 0, y: 0 },
      { x: 70, y: 0 },
    ],
    width: 70,
    height: 1,
  })
  const hint = newElement('text', {
    x: 500,
    y: 330,
    width: 300,
    height: 60,
    text: 'Double-click a shape to add text.',
    fontSize: 16,
    textAlign: 'left',
    strokeColor: '#868e96',
  })
  return [title, subtitle, box, arrow, box2, hint]
}

export function templateFlow(): SceneElement[] {
  const elements: SceneElement[] = []
  const nodes = ['Idea', 'Sketch', 'Review', 'Ship']
  nodes.forEach((label, index) => {
    elements.push(
      newElement(index === 0 ? 'ellipse' : 'rectangle', {
        x: 80 + index * 220,
        y: 180,
        width: 160,
        height: 90,
        backgroundColor: ['#ffec99', '#a5d8ff', '#b2f2bb', '#ffc9c9'][index],
        fillStyle: 'solid',
        text: label,
      }),
    )
    if (index < nodes.length - 1) {
      elements.push(
        newElement('arrow', {
          x: 240 + index * 220,
          y: 225,
          points: [
            { x: 0, y: 0 },
            { x: 60, y: 0 },
          ],
          width: 60,
          height: 1,
        }),
      )
    }
  })
  elements.push(
    newElement('text', {
      x: 80,
      y: 90,
      width: 400,
      height: 40,
      text: 'Product flow',
      fontSize: 30,
      textAlign: 'left',
    }),
  )
  return elements
}
