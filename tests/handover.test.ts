import { describe, expect, test } from 'bun:test'
import { HANDOVER_WAIT, handoverRefusal } from '../src/worker/collab/sessionObject'

const base = {
  live: true,
  permission: 'edit' as const,
  role: 'leaf' as const,
  hostPresent: false,
  awayMs: HANDOVER_WAIT + 1,
}

describe('host handover rule', () => {
  test('an editor takes over after the wait', () => {
    expect(handoverRefusal(base)).toBeNull()
  })

  test('the wait is ten seconds', () => {
    expect(HANDOVER_WAIT).toBe(10_000)
  })

  test('a host that is still here keeps the seat', () => {
    expect(handoverRefusal({ ...base, hostPresent: true })).toBe('The host is still here.')
  })

  test('a guest must wait out the grace', () => {
    expect(handoverRefusal({ ...base, awayMs: HANDOVER_WAIT - 1 })).toBe(
      'Wait a moment, then try again.',
    )
  })

  test('a host that never left blocks the seat', () => {
    expect(handoverRefusal({ ...base, awayMs: null })).toBe('The host is still here.')
  })

  test('a view-only session has nothing to hand over', () => {
    expect(handoverRefusal({ ...base, permission: 'view' })).toBe('This session is view only.')
  })

  test('a viewer cannot take over', () => {
    expect(handoverRefusal({ ...base, role: 'viewer' })).toBe('A viewer cannot take over.')
  })

  test('the host cannot take over from itself', () => {
    expect(handoverRefusal({ ...base, role: 'host' })).toBe('You are already the host.')
  })

  test('an ended session refuses everyone', () => {
    expect(handoverRefusal({ ...base, live: false })).toBe('This session has ended.')
  })
})
