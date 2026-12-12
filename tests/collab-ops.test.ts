import { describe, expect, test } from 'bun:test'
import { applyOps, diffElements, incomingAction, rememberOp } from '../src/client/collab/ops'
import type { SceneElement } from '../src/shared/types'

const el = (id: string, x: number, version = 1): SceneElement => ({
  id,
  type: 'rectangle',
  x,
  y: 0,
  width: 10,
  height: 10,
  angle: 0,
  strokeColor: '#000',
  backgroundColor: 'transparent',
  fillStyle: 'hachure',
  strokeWidth: 2,
  strokeStyle: 'solid',
  roughness: 1,
  opacity: 100,
  seed: 1,
  version,
  updatedAt: 1,
})

describe('live session ops', () => {
  test('a moved shape becomes one upsert', () => {
    const ops = diffElements([el('a', 0)], [el('a', 5, 2)])
    expect(ops).toHaveLength(1)
    expect(ops[0]).toEqual({ kind: 'upsert', elements: [el('a', 5, 2)] })
  })

  test('a removed shape becomes a delete', () => {
    const ops = diffElements([el('a', 0), el('b', 0)], [el('a', 0)])
    expect(ops).toEqual([{ kind: 'delete', ids: ['b'] }])
  })

  test('no change makes no ops', () => {
    expect(diffElements([el('a', 0)], [el('a', 0)])).toEqual([])
  })

  test('apply keeps order and adds new shapes at the end', () => {
    const next = applyOps([el('a', 0), el('b', 0)], [
      { kind: 'upsert', elements: [el('b', 9, 2)] },
      { kind: 'upsert', elements: [el('c', 1)] },
    ])
    expect(next.map((e) => e.id)).toEqual(['a', 'b', 'c'])
    expect(next[1].x).toBe(9)
  })

  test('apply removes deleted shapes', () => {
    const next = applyOps([el('a', 0), el('b', 0)], [{ kind: 'delete', ids: ['a'] }])
    expect(next.map((e) => e.id)).toEqual(['b'])
  })

  test('a replace swaps the whole list', () => {
    const next = applyOps([el('a', 0)], [{ kind: 'replace', elements: [el('z', 2)] }])
    expect(next.map((e) => e.id)).toEqual(['z'])
  })

  test('an old or repeated op is dropped', () => {
    expect(incomingAction(5, 5, false)).toBe('drop')
    expect(incomingAction(5, 4, false)).toBe('drop')
  })

  test('the next op applies', () => {
    expect(incomingAction(5, 6, false)).toBe('apply')
    expect(incomingAction(0, 1, false)).toBe('apply')
  })

  test('a hole in the numbers asks for a resync', () => {
    expect(incomingAction(5, 7, false)).toBe('gap')
    expect(incomingAction(5, 7, true)).toBe('apply')
  })

  test('a seen op id is remembered and the list stays small', () => {
    const seen = new Set<string>()
    for (let i = 0; i < 100; i += 1) rememberOp(seen, `op-${i}`, 8)
    expect(seen.size).toBe(8)
    expect(seen.has('op-99')).toBe(true)
    expect(seen.has('op-0')).toBe(false)
  })
})
