import { describe, expect, test } from 'bun:test'
import { isDarkColor } from '../src/client/lib/render'

describe('thumbnail colours', () => {
  test('finds dark and light colours', () => {
    expect(isDarkColor('#121212')).toBe(true)
    expect(isDarkColor('#1c1917')).toBe(true)
    expect(isDarkColor('#ffffff')).toBe(false)
    expect(isDarkColor('#f8fafc')).toBe(false)
    expect(isDarkColor('fff')).toBe(false)
    expect(isDarkColor('not-a-colour')).toBe(false)
  })
})

import { contrastElements } from '../src/client/lib/render'
import type { SceneElement } from '../src/shared/types'

function shape(strokeColor: string): SceneElement {
  return {
    id: 'a',
    type: 'rectangle',
    x: 0,
    y: 0,
    width: 10,
    height: 10,
    angle: 0,
    strokeColor,
    backgroundColor: 'transparent',
    fillStyle: 'solid',
    strokeWidth: 2,
    strokeStyle: 'solid',
    roughness: 1,
    opacity: 1,
    seed: 1,
    version: 1,
  } as SceneElement
}

describe('thumbnail contrast', () => {
  test('swaps the default ink on a dark background', () => {
    const [dark] = contrastElements([shape('#1e1e1e')], '#121212')
    expect(dark!.strokeColor).toBe('#e5e5e5')
    const [light] = contrastElements([shape('#e5e5e5')], '#ffffff')
    expect(light!.strokeColor).toBe('#1e1e1e')
  })

  test('judges a filled shape by its own fill, not the canvas', () => {
    const blue = { ...shape('#1e1e1e'), backgroundColor: '#a5d8ff' }
    const [onDark] = contrastElements([blue], '#121212')
    expect(onDark!.strokeColor).toBe('#1e1e1e')
    const navy = { ...shape('#e5e5e5'), backgroundColor: '#1e3a8a' }
    const [onLight] = contrastElements([navy], '#ffffff')
    expect(onLight!.strokeColor).toBe('#e5e5e5')
  })

  test('keeps colours the user picked', () => {
    const [red] = contrastElements([shape('#e03131')], '#121212')
    expect(red!.strokeColor).toBe('#e03131')
    const [blue] = contrastElements([shape('#1971c2')], '#ffffff')
    expect(blue!.strokeColor).toBe('#1971c2')
  })
})
