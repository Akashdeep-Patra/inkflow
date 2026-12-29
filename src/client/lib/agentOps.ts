import type { ElementType, SceneElement } from '../../shared/types'
import { newElement } from './factory'
import { boundsOf, elementBounds, moveElement, resizeElement } from './geometry'

export const ELEMENT_TYPES: ElementType[] = [
  'rectangle',
  'diamond',
  'ellipse',
  'arrow',
  'line',
  'freedraw',
  'text',
  'stickynote',
  'image',
  'frame',
  'embed',
]

const TYPE_ALIASES: Record<string, ElementType> = {
  rect: 'rectangle',
  box: 'rectangle',
  circle: 'ellipse',
  oval: 'ellipse',
  sticky: 'stickynote',
  note: 'stickynote',
  drawing: 'freedraw',
  pen: 'freedraw',
  embed: 'embed',
}

export function normalizeElementType(input: unknown): ElementType {
  if (typeof input !== 'string') throw new Error('Element type must be a string.');
  const key = input.trim().toLowerCase();
  const mapped = TYPE_ALIASES[key] ?? key;
  if (!ELEMENT_TYPES.includes(mapped as ElementType)) {
    throw new Error(`Unknown element type: ${input}. Use ${ELEMENT_TYPES.join(', ')}.`);
  }
  return mapped as ElementType;
}

function freshId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return `el-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

/** Turn agent or import input into a valid element with a new id. */
export function elementFromInput(input: unknown): SceneElement {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('Element must be an object with a type.');
  }
  const raw = input as Record<string, unknown>;
  const type = normalizeElementType(raw.type);
  const props: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (key === 'id' || key === 'type' || key === 'version' || key === 'updatedAt') continue;
    if (value === undefined) continue;
    props[key] = value;
  }
  const el = newElement(type, props as Partial<SceneElement>);
  return { ...el, id: freshId(), version: 1, updatedAt: Date.now() };
}

function pick(elements: SceneElement[], ids: string[]): SceneElement[] {
  const wanted = new Set(ids);
  const found = elements.filter((el) => wanted.has(el.id));
  const missing = ids.filter((id) => !found.some((el) => el.id === id));
  if (missing.length) throw new Error(`Element not found: ${missing.join(', ')}.`);
  return found;
}

function ensureUnlocked(found: SceneElement[], action = 'changed'): void {
  const locked = found.find((el) => el.locked);
  if (locked) throw new Error(`Element ${locked.id} is locked and cannot be ${action}. Unlock it first.`);
}

function withUpdated(elements: SceneElement[], updates: Map<string, SceneElement>): SceneElement[] {
  return elements.map((el) => updates.get(el.id) ?? el);
}

export function applyElementPatch(
  elements: SceneElement[],
  ids: string[],
  patch: Record<string, unknown>,
): SceneElement[] {
  const found = pick(elements, ids);
  const clean: Partial<SceneElement> = {};
  for (const [key, value] of Object.entries(patch ?? {})) {
    if (key === 'id' || key === 'version' || key === 'updatedAt') continue;
    if (value === undefined) continue;
    if (key === 'type') (clean as Record<string, unknown>).type = normalizeElementType(value);
    else (clean as Record<string, unknown>)[key] = value;
  }
  const unlocking = clean.locked === false;
  if (!unlocking) ensureUnlocked(found, 'changed');
  const wanted = new Set(ids);
  const now = Date.now();
  return elements.map((el) => {
    if (!wanted.has(el.id)) return el;
    if (el.locked && !unlocking) return el;
    return { ...el, ...clean, id: el.id, updatedAt: now, version: el.version + 1 };
  });
}

export function moveElements(
  elements: SceneElement[],
  ids: string[],
  dx: number,
  dy: number,
): SceneElement[] {
  const found = pick(elements, ids);
  ensureUnlocked(found, 'moved');
  const wanted = new Set(ids);
  return elements.map((el) => (wanted.has(el.id) ? moveElement(el, dx, dy) : el));
}

export function resizeElements(
  elements: SceneElement[],
  ids: string[],
  patch: { x?: number; y?: number; width?: number; height?: number; keepAspect?: boolean },
): SceneElement[] {
  const found = pick(elements, ids);
  ensureUnlocked(found, 'resized');
  const updates = new Map<string, SceneElement>();
  for (const el of found) {
    const b = elementBounds(el);
    let next = el;
    if (patch.width !== undefined || patch.height !== undefined) {
      const nextWidth = patch.width !== undefined ? Math.max(4, patch.width) : b.width;
      const nextHeight = patch.height !== undefined ? Math.max(4, patch.height) : b.height;
      next = resizeElement(
        next,
        'se',
        nextWidth - b.width,
        nextHeight - b.height,
        patch.keepAspect ?? false,
      );
    }
    if (patch.x !== undefined || patch.y !== undefined) {
      const nb = elementBounds(next);
      const dx = patch.x !== undefined ? patch.x - nb.x : 0;
      const dy = patch.y !== undefined ? patch.y - nb.y : 0;
      next = moveElement(next, dx, dy);
    }
    updates.set(el.id, next);
  }
  return withUpdated(elements, updates);
}

export function rotateElements(
  elements: SceneElement[],
  ids: string[],
  angle: number,
): SceneElement[] {
  return applyElementPatch(elements, ids, { angle });
}

export type Alignment = 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom';

export function alignElements(
  elements: SceneElement[],
  ids: string[],
  alignment: Alignment,
): SceneElement[] {
  if (ids.length < 2) throw new Error('Select at least two elements to align.');
  const found = pick(elements, ids);
  ensureUnlocked(found, 'aligned');
  const group = boundsOf(found);
  if (!group) throw new Error('No matching elements were found.');
  const updates = new Map<string, SceneElement>();
  for (const el of found) {
    const b = elementBounds(el);
    let dx = 0;
    let dy = 0;
    if (alignment === 'left') dx = group.x - b.x;
    if (alignment === 'center') dx = group.x + (group.width - b.width) / 2 - b.x;
    if (alignment === 'right') dx = group.x + group.width - (b.x + b.width);
    if (alignment === 'top') dy = group.y - b.y;
    if (alignment === 'middle') dy = group.y + (group.height - b.height) / 2 - b.y;
    if (alignment === 'bottom') dy = group.y + group.height - (b.y + b.height);
    updates.set(el.id, moveElement(el, dx, dy));
  }
  return withUpdated(elements, updates);
}

export function distributeElements(
  elements: SceneElement[],
  ids: string[],
  axis: 'horizontal' | 'vertical',
): SceneElement[] {
  if (ids.length < 3) throw new Error('Select at least three elements to distribute.');
  const found = pick(elements, ids);
  ensureUnlocked(found, 'moved');
  const sorted = found.length
    ? [...found].sort((a, b) => {
        const ab = elementBounds(a);
        const bb = elementBounds(b);
        return axis === 'horizontal' ? ab.x - bb.x : ab.y - bb.y;
      })
    : [];
  const firstBounds = elementBounds(sorted[0]!);
  const lastBounds = elementBounds(sorted[sorted.length - 1]!);
  const sizes = sorted.map((el) => elementBounds(el));
  const span =
    axis === 'horizontal'
      ? lastBounds.x + lastBounds.width - firstBounds.x
      : lastBounds.y + lastBounds.height - firstBounds.y;
  const total =
    axis === 'horizontal'
      ? sizes.reduce((sum, b) => sum + b.width, 0)
      : sizes.reduce((sum, b) => sum + b.height, 0);
  const gap = (span - total) / (sorted.length - 1);
  const updates = new Map<string, SceneElement>();
  let cursor = axis === 'horizontal' ? firstBounds.x : firstBounds.y;
  sorted.forEach((el, index) => {
    const b = elementBounds(el);
    if (index > 0) {
      const current = axis === 'horizontal' ? b.x : b.y;
      const delta = cursor - current;
      updates.set(el.id, moveElement(el, axis === 'horizontal' ? delta : 0, axis === 'vertical' ? delta : 0));
    }
    cursor += (axis === 'horizontal' ? b.width : b.height) + gap;
  });
  return withUpdated(elements, updates);
}

export function reorderElements(
  elements: SceneElement[],
  ids: string[],
  order: 'front' | 'back' | 'forward' | 'backward',
): SceneElement[] {
  if (!ids.length) throw new Error('Select elements to reorder.');
  pick(elements, ids);
  const wanted = new Set(ids);
  if (order === 'front') {
    return [...elements.filter((el) => !wanted.has(el.id)), ...elements.filter((el) => wanted.has(el.id))];
  }
  if (order === 'back') {
    return [...elements.filter((el) => wanted.has(el.id)), ...elements.filter((el) => !wanted.has(el.id))];
  }
  const direction = order === 'forward' ? 1 : -1;
  const list = elements.slice();
  const indices: number[] = [];
  list.forEach((el, index) => {
    if (wanted.has(el.id)) indices.push(index);
  });
  const ordered = direction === 1 ? indices.reverse() : indices;
  for (const index of ordered) {
    if (list[index]?.locked) continue;
    const target = index + direction;
    if (target < 0 || target >= list.length) continue;
    const current = list[index]!;
    list[index] = list[target]!;
    list[target] = current;
  }
  return list;
}

export function duplicateElements(
  elements: SceneElement[],
  ids: string[],
  offset = 20,
): { elements: SceneElement[]; copies: SceneElement[] } {
  const wanted = new Set(ids);
  const now = Date.now();
  const copies = elements
    .filter((el) => wanted.has(el.id) && !el.locked)
    .map((el) => ({
      ...el,
      id: freshId(),
      x: el.x + offset,
      y: el.y + offset,
      locked: false,
      version: 1,
      updatedAt: now,
      points: el.points ? el.points.map((p) => ({ ...p })) : el.points,
    }));
  return { elements: copies.length ? [...elements, ...copies] : elements, copies };
}

export function deleteElements(
  elements: SceneElement[],
  ids: string[],
): { elements: SceneElement[]; removed: string[]; locked: string[] } {
  const wanted = new Set(ids);
  const removed: string[] = [];
  const locked: string[] = [];
  const remaining = elements.filter((el) => {
    if (!wanted.has(el.id)) return true;
    if (el.locked) {
      locked.push(el.id);
      return true;
    }
    removed.push(el.id);
    return false;
  });
  return { elements: remaining, removed, locked };
}

function legacyNodeToInput(node: unknown): unknown {
  if (!node || typeof node !== 'object') return node;
  const raw = node as Record<string, unknown>;
  const copy: Record<string, unknown> = { ...raw };
  if (copy.type === 'rect') copy.type = 'rectangle';
  if (copy.type === 'ellipse' && raw.ellipse) delete copy.ellipse;
  if (copy.opacity !== undefined && typeof copy.opacity === 'number' && copy.opacity > 0 && copy.opacity <= 1) {
    copy.opacity = Math.round(copy.opacity * 100);
  }
  return copy;
}

function payloadElements(data: unknown): unknown[] {
  if (Array.isArray(data)) return data;
  if (!data || typeof data !== 'object') return [];
  const raw = data as Record<string, unknown>;
  if (Array.isArray(raw.elements)) return raw.elements;
  if (raw.content && typeof raw.content === 'object') {
    const content = raw.content as Record<string, unknown>;
    if (Array.isArray(content.elements)) return content.elements;
  }
  if (raw.scene && typeof raw.scene === 'object') {
    const inner = raw.scene as Record<string, unknown>;
    if (Array.isArray(inner.elements)) return inner.elements;
    if (inner.content && typeof inner.content === 'object') {
      const content = inner.content as Record<string, unknown>;
      if (Array.isArray(content.elements)) return content.elements;
    }
    if (Array.isArray(inner.nodes)) return inner.nodes.map(legacyNodeToInput);
  }
  if (Array.isArray(raw.nodes)) return raw.nodes.map(legacyNodeToInput);
  return [];
}

/** Read elements from exported files, scene data, or legacy scene nodes. */
export function importSceneElements(data: unknown): SceneElement[] {
  const list = payloadElements(data);
  if (!list.length) throw new Error('No elements were found in that data.');
  return list.map((item) => elementFromInput(item));
}
