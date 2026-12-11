import { describe, expect, test } from 'bun:test'
import { isArrowKey, isInputLike, isWritableElement, shouldBailCanvasKeys } from '../src/client/lib/keyboard'

function fakeTarget(tagName: string, extra: { isContentEditable?: boolean; closest?: (sel: string) => unknown } = {}) {
  return {
    tagName,
    isContentEditable: extra.isContentEditable ?? false,
    closest: extra.closest ?? (() => null),
  } as unknown as EventTarget
}

function keyEvent(key: string, target: EventTarget | null, extra: Partial<KeyboardEvent> = {}) {
  return { key, target, ...extra } as unknown as KeyboardEvent
}

describe('isWritableElement', () => {
  test('fields are writable', () => {
    expect(isWritableElement(fakeTarget('TEXTAREA'))).toBe(true)
    expect(isWritableElement(fakeTarget('INPUT'))).toBe(true)
    expect(isWritableElement(fakeTarget('SELECT'))).toBe(true)
    expect(isWritableElement(fakeTarget('DIV', { isContentEditable: true }))).toBe(true)
  })

  test('canvas and buttons are not writable', () => {
    expect(isWritableElement(fakeTarget('DIV'))).toBe(false)
    expect(isWritableElement(fakeTarget('BUTTON'))).toBe(false)
    expect(isWritableElement(null)).toBe(false)
  })
})

describe('isInputLike', () => {
  test('writable fields are input-like', () => {
    expect(isInputLike(fakeTarget('INPUT'))).toBe(true)
  })

  test('button chrome is input-like via closest', () => {
    const button = fakeTarget('SPAN', { closest: () => ({}) })
    expect(isInputLike(button)).toBe(true)
    expect(isWritableElement(button)).toBe(false)
  })

  test('plain canvas div is not input-like', () => {
    expect(isInputLike(fakeTarget('DIV'))).toBe(false)
  })
})

describe('shouldBailCanvasKeys', () => {
  test('letters typed in a field bail', () => {
    expect(shouldBailCanvasKeys(keyEvent('r', fakeTarget('TEXTAREA')), false)).toBe(true)
  })

  test('Escape never bails', () => {
    expect(shouldBailCanvasKeys(keyEvent('Escape', fakeTarget('TEXTAREA')), false)).toBe(false)
    expect(shouldBailCanvasKeys(keyEvent('Escape', fakeTarget('DIV')), true)).toBe(false)
  })

  test('open text edit bails even when the target lags focus', () => {
    expect(shouldBailCanvasKeys(keyEvent('v', fakeTarget('DIV')), true)).toBe(true)
  })

  test('canvas letters do not bail', () => {
    expect(shouldBailCanvasKeys(keyEvent('r', fakeTarget('DIV')), false)).toBe(false)
    expect(shouldBailCanvasKeys(keyEvent('r', null), false)).toBe(false)
  })
})

describe('isArrowKey', () => {
  test('recognises the four arrows only', () => {
    expect(isArrowKey('ArrowUp')).toBe(true)
    expect(isArrowKey('ArrowRight')).toBe(true)
    expect(isArrowKey('a')).toBe(false)
  })
})
