/**
 * A generated identity for a live session. There are no accounts, so each
 * peer gets a stable name mark: initials, one theme tone and one doodle,
 * all picked from a hash of the peer. The same peer always gets the same
 * mark on every screen.
 */

const TONES = ['accent', 'info', 'success', 'warning', 'danger'] as const

export type AvatarTone = (typeof TONES)[number]

export type AvatarIdentity = {
  initials: string
  tone: AvatarTone
  doodle: 0 | 1 | 2
}

function hash(text: string): number {
  let value = 2166136261
  for (let index = 0; index < text.length; index += 1) {
    value ^= text.charCodeAt(index)
    value = Math.imul(value, 16777619)
  }
  return value >>> 0
}

/** "Mina Park" gives "MP"; "Mina" gives "MI"; "" gives "?". */
export function initialsFor(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean)
  if (!words.length) return '?'
  if (words.length === 1) {
    const single = words[0]!
    return (single.length > 1 ? single.slice(0, 2) : single).toUpperCase()
  }
  return `${words[0]![0]}${words[words.length - 1]![0]}`.toUpperCase()
}

export function identityFor(seed: string, name: string): AvatarIdentity {
  const value = hash(seed || name || 'guest')
  return {
    initials: initialsFor(name || 'Guest'),
    tone: TONES[value % TONES.length]!,
    doodle: ((value >>> 3) % 3) as 0 | 1 | 2,
  }
}

/** The raw theme variable for a tone, for an inline SVG fill. */
export function toneVar(tone: AvatarTone): string {
  return `var(--${tone})`
}

/** The theme token colour for a peer, used by avatars and cursors. */
export function avatarColor(seed: string, name: string): string {
  return `var(--${identityFor(seed, name).tone})`
}
