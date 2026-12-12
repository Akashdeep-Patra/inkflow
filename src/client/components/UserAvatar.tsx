import { identityFor, toneVar } from '../collab/avatar'

/**
 * A generated avatar. There is no upload and no account: the initials, the
 * tone and the doodle come from the peer, so a person keeps the same mark.
 */
export function UserAvatar({
  name,
  seed,
  size = 26,
  ring = false,
  className = '',
  title,
}: {
  name: string
  seed?: string
  size?: number
  ring?: boolean
  className?: string
  title?: string
}) {
  const id = identityFor(seed ?? name, name)
  return (
    <span
      className={`relative inline-flex shrink-0 items-center justify-center rounded-full ${ring ? 'ring-2 ring-paper' : ''} ${className}`}
      style={{ width: size, height: size }}
      title={title}
    >
      <svg
        viewBox="0 0 32 32"
        width={size}
        height={size}
        role="img"
        aria-label={name}
        className="block rounded-full"
      >
        <circle cx="16" cy="16" r="16" fill={toneVar(id.tone)} />
        {id.doodle === 0 && <path d="M0 25 Q16 12 32 25 V32 H0 Z" fill="var(--paper)" opacity="0.26" />}
        {id.doodle === 1 && <circle cx="27" cy="5" r="10" fill="var(--paper)" opacity="0.2" />}
        {id.doodle === 2 && (
          <path d="M-4 7 Q16 21 36 7" stroke="var(--paper)" strokeWidth="3" fill="none" opacity="0.28" />
        )}
        <text
          x="16"
          y="21"
          textAnchor="middle"
          fontSize="12"
          fontWeight="650"
          fill="var(--paper)"
          style={{ letterSpacing: '0.2px' }}
        >
          {id.initials}
        </text>
      </svg>
    </span>
  )
}
