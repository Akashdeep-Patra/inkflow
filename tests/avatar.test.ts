import { describe, expect, test } from 'bun:test'
import { avatarColor, identityFor, initialsFor, toneVar } from '../src/client/collab/avatar'

describe('initialsFor', () => {
  test('takes the first and last letter of a full name', () => {
    expect(initialsFor('Mina Park')).toBe('MP')
    expect(initialsFor('Ada Lovelace Reed')).toBe('AR')
  })

  test('takes two letters from a single name', () => {
    expect(initialsFor('Sam')).toBe('SA')
    expect(initialsFor('x')).toBe('X')
  })

  test('handles an empty name', () => {
    expect(initialsFor('   ')).toBe('?')
  })
})

describe('identityFor', () => {
  test('is stable for one peer', () => {
    const first = identityFor('peer-1', 'Mina Park')
    const second = identityFor('peer-1', 'Mina Park')
    expect(second).toEqual(first)
    expect(first.initials).toBe('MP')
  })

  test('gives one of the five tones and one of the three doodles', () => {
    const tones = new Set<string>()
    for (let index = 0; index < 40; index += 1) {
      const id = identityFor(`peer-${index}`, `Guest ${index}`)
      tones.add(id.tone)
      expect(id.doodle).toBeGreaterThanOrEqual(0)
      expect(id.doodle).toBeLessThanOrEqual(2)
    }
    expect(tones.size).toBe(5)
  })

  test('falls back to a guest mark', () => {
    expect(identityFor('', '').initials).toBe('GU')
  })
})

describe('colours', () => {
  test('point at theme tokens, never a fixed colour', () => {
    expect(toneVar('accent')).toBe('var(--accent)')
    expect(avatarColor('peer-1', 'Mina Park')).toMatch(/^var\(--(accent|info|success|warning|danger)\)$/)
  })
})
