import type { SceneElement } from '../../shared/types'

/** One change to the shared scene. Only the host sends ops to the room. */
export type CollabOp =
  | { kind: 'upsert'; elements: SceneElement[] }
  | { kind: 'delete'; ids: string[] }
  | { kind: 'replace'; elements: SceneElement[] }

const MAX_BATCH = 200

/**
 * What changed between two element lists. A batch of whole elements is
 * cheap to send and needs no field-level merge: the host is the only writer,
 * so the newest element is the truth.
 */
export function diffElements(prev: SceneElement[], next: SceneElement[]): CollabOp[] {
  const before = new Map(prev.map((el) => [el.id, el]))
  const after = new Set(next.map((el) => el.id))
  const upserts: SceneElement[] = []
  for (const el of next) {
    const old = before.get(el.id)
    if (!old || changed(old, el)) upserts.push(el)
    if (upserts.length >= MAX_BATCH) break
  }
  const deletes = prev.filter((el) => !after.has(el.id)).map((el) => el.id)
  const ops: CollabOp[] = []
  if (upserts.length) ops.push({ kind: 'upsert', elements: upserts })
  if (deletes.length) ops.push({ kind: 'delete', ids: deletes })
  if (!ops.length && prev.length !== next.length) ops.push({ kind: 'replace', elements: next })
  return ops
}

function changed(a: SceneElement, b: SceneElement): boolean {
  return (
    a.x !== b.x ||
    a.y !== b.y ||
    a.width !== b.width ||
    a.height !== b.height ||
    a.angle !== b.angle ||
    a.version !== b.version ||
    a.updatedAt !== b.updatedAt ||
    a.text !== b.text ||
    a.strokeColor !== b.strokeColor ||
    a.backgroundColor !== b.backgroundColor ||
    a.strokeWidth !== b.strokeWidth ||
    a.strokeStyle !== b.strokeStyle ||
    a.opacity !== b.opacity ||
    a.locked !== b.locked ||
    a.arrowType !== b.arrowType ||
    a.roundness !== b.roundness ||
    (a.points?.length ?? 0) !== (b.points?.length ?? 0)
  )
}

export function applyOps(list: SceneElement[], ops: CollabOp[]): SceneElement[] {
  let next = list
  for (const op of ops) {
    if (op.kind === 'replace') {
      next = op.elements
      continue
    }
    if (op.kind === 'delete') {
      const gone = new Set(op.ids)
      next = next.filter((el) => !gone.has(el.id))
      continue
    }
    const map = new Map(next.map((el) => [el.id, el]))
    for (const el of op.elements) map.set(el.id, el)
    // Keep the z-order of the old list and add new shapes at the end.
    const order = next.map((el) => el.id).filter((id) => map.has(id))
    for (const el of op.elements) if (!order.includes(el.id)) order.push(el.id)
    next = order.map((id) => map.get(id)!).filter(Boolean)
  }
  return next
}

/**
 * How an incoming op batch relates to what this peer already applied.
 * `gap` means an op went missing, so the peer must ask for a full state.
 */
export function incomingAction(
  lastSeq: number,
  seq: number,
  isFull: boolean,
): 'apply' | 'drop' | 'gap' {
  if (!seq) return 'apply'
  if (seq <= lastSeq) return 'drop'
  if (!isFull && lastSeq > 0 && seq > lastSeq + 1) return 'gap'
  return 'apply'
}

/** Keeps the last `size` op ids, so a duplicate delivery is ignored. */
export function rememberOp(seen: Set<string>, id: string, size = 64): void {
  if (!id) return
  seen.add(id)
  if (seen.size > size) {
    const oldest = seen.values().next().value
    if (oldest !== undefined) seen.delete(oldest)
  }
}
