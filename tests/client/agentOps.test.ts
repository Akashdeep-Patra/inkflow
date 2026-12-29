import { describe, expect, it } from "vitest";
import {
  alignElements,
  applyElementPatch,
  deleteElements,
  distributeElements,
  duplicateElements,
  elementFromInput,
  importSceneElements,
  moveElements,
  normalizeElementType,
  reorderElements,
  resizeElements,
  rotateElements,
} from "../../src/client/lib/agentOps";
import { elementBounds } from "../../src/client/lib/geometry";
import type { SceneElement } from "../../src/shared/types";

function el(overrides: Record<string, unknown>): SceneElement {
  const made = elementFromInput({ type: "rectangle", ...overrides });
  return typeof overrides.id === "string" ? { ...made, id: overrides.id } : made;
}

describe("agent element operations", () => {
  it("normalizes types and builds valid elements with fresh ids", () => {
    expect(normalizeElementType("rect")).toBe("rectangle");
    expect(normalizeElementType("STICKY")).toBe("stickynote");
    expect(normalizeElementType("Ellipse")).toBe("ellipse");
    expect(() => normalizeElementType("triangle")).toThrow(/Unknown element type/);

    const box = elementFromInput({ id: "forged", type: "note", x: 10, y: 20, text: "Hi", locked: true });
    expect(box.id).not.toBe("forged");
    expect(box.type).toBe("stickynote");
    expect(box.x).toBe(10);
    expect(box.y).toBe(20);
    expect(box.text).toBe("Hi");
    expect(box.locked).toBe(true);
    expect(box.version).toBe(1);
    expect(box.backgroundColor).toBe("#ffec99");
    expect(() => elementFromInput({ type: "nope" })).toThrow(/Unknown element type/);
    expect(() => elementFromInput("rect")).toThrow(/must be an object/);
  });

  it("patches elements while protecting locked shapes and immutable ids", () => {
    const a = el({ id: "a", x: 0, text: "old" });
    const b = el({ id: "b", locked: true });
    const next = applyElementPatch([a, b], ["a"], { id: "forged", text: "new", strokeWidth: 4, version: 99 });
    expect(next[0]!.id).toBe("a");
    expect(next[0]!.text).toBe("new");
    expect(next[0]!.strokeWidth).toBe(4);
    expect(next[0]!.version).toBe(a.version + 1);
    expect(next[0]!.updatedAt).toBeGreaterThanOrEqual(a.updatedAt);
    expect(() => applyElementPatch([a, b], ["b"], { text: "no" })).toThrow(/locked/);
    expect(applyElementPatch([a, b], ["b"], { locked: false })[1]!.locked).toBe(false);
    expect(() => applyElementPatch([a], ["missing"], { text: "x" })).toThrow(/not found/);
  });

  it("moves, resizes, and rotates elements", () => {
    const a = el({ id: "a", x: 10, y: 20, width: 100, height: 50 });
    const moved = moveElements([a], ["a"], 15, -5);
    expect(moved[0]).toMatchObject({ x: 25, y: 15, version: 2 });
    expect(() => moveElements([{ ...a, locked: true }], ["a"], 1, 1)).toThrow(/locked/);

    const resized = resizeElements([a], ["a"], { x: 50, y: 60, width: 200, height: 80 });
    expect(elementBounds(resized[0]!)).toEqual({ x: 50, y: 60, width: 200, height: 80 });
    const proportional = resizeElements([a], ["a"], { width: 200, height: 100, keepAspect: true });
    expect(proportional[0]!.width).toBe(200);
    expect(proportional[0]!.height).toBe(100);

    const arrow = elementFromInput({ type: "arrow", x: 0, y: 0, width: 180, height: 1 });
    const wider = resizeElements([arrow], [arrow.id], { width: 90, height: 1 });
    expect(wider[0]!.points?.at(-1)).toEqual({ x: 90, y: 0 });

    const rotated = rotateElements([a], ["a"], Math.PI / 2);
    expect(rotated[0]!.angle).toBeCloseTo(Math.PI / 2);
  });

  it("aligns and distributes elements by their bounds", () => {
    const a = el({ id: "a", x: 0, y: 0, width: 100, height: 50 });
    const b = el({ id: "b", x: 200, y: 100, width: 50, height: 80 });
    const left = alignElements([a, b], ["a", "b"], "left");
    expect(left.map((entry) => entry.x)).toEqual([0, 0]);
    const right = alignElements([a, b], ["a", "b"], "right");
    expect(right.map((entry) => entry.x)).toEqual([150, 200]);
    const top = alignElements([a, b], ["a", "b"], "top");
    expect(top.map((entry) => entry.y)).toEqual([0, 0]);
    const bottom = alignElements([a, b], ["a", "b"], "bottom");
    expect(bottom.map((entry) => entry.y)).toEqual([130, 100]);
    expect(() => alignElements([a], ["a"], "left")).toThrow(/at least two/);

    const one = el({ id: "1", x: 0, y: 0, width: 50, height: 50 });
    const two = el({ id: "2", x: 70, y: 0, width: 20, height: 50 });
    const three = el({ id: "3", x: 400, y: 0, width: 50, height: 50 });
    const distributed = distributeElements([one, two, three], ["1", "2", "3"], "horizontal");
    const bounds = distributed.map((entry) => elementBounds(entry));
    expect(bounds[0]!.x).toBe(0);
    expect(bounds[2]!.x + bounds[2]!.width).toBe(450);
    expect(bounds[1]!.x - (bounds[0]!.x + bounds[0]!.width)).toBeCloseTo(bounds[2]!.x - (bounds[1]!.x + bounds[1]!.width));
    expect(() => distributeElements([one, two], ["1", "2"], "horizontal")).toThrow(/at least three/);

    const vertical = distributeElements(
      [one, el({ id: "v2", x: 0, y: 80, width: 50, height: 40 }), el({ id: "v3", x: 0, y: 300, width: 50, height: 50 })],
      ["1", "v2", "v3"],
      "vertical",
    );
    expect(elementBounds(vertical[1]!).y).toBeCloseTo(155);
  });

  it("reorders, duplicates, and deletes elements", () => {
    const a = el({ id: "a" });
    const b = el({ id: "b" });
    const c = el({ id: "c" });
    expect(reorderElements([a, b, c], ["a"], "front").map((entry) => entry.id)).toEqual(["b", "c", "a"]);
    expect(reorderElements([a, b, c], ["c"], "back").map((entry) => entry.id)).toEqual(["c", "a", "b"]);
    expect(reorderElements([a, b, c], ["a"], "forward").map((entry) => entry.id)).toEqual(["b", "a", "c"]);
    expect(reorderElements([a, b, c], ["c"], "backward").map((entry) => entry.id)).toEqual(["a", "c", "b"]);
    expect(() => reorderElements([a, b], ["missing"], "front")).toThrow(/not found/);

    const duplicate = duplicateElements([a, { ...b, locked: true }], ["a", "b"], 10);
    expect(duplicate.copies).toHaveLength(1);
    expect(duplicate.copies[0]!.x).toBe(a.x + 10);
    expect(duplicate.copies[0]!.id).not.toBe(a.id);
    expect(duplicate.elements).toHaveLength(3);

    const removed = deleteElements([a, { ...b, locked: true }, c], ["a", "b"]);
    expect(removed.removed).toEqual(["a"]);
    expect(removed.locked).toEqual(["b"]);
    expect(removed.elements.map((entry) => entry.id)).toEqual(["b", "c"]);
  });

  it("imports arrays, scene files, and legacy node lists", () => {
    const fromArray = importSceneElements([{ type: "rect", x: 1, y: 2 }]);
    expect(fromArray[0]).toMatchObject({ type: "rectangle", x: 1, y: 2 });
    const fromScene = importSceneElements({ scene: { content: { elements: [{ type: "ellipse", x: 3 }] } } });
    expect(fromScene[0]!.type).toBe("ellipse");
    const fromLegacy = importSceneElements({ nodes: [{ type: "rect", x: 0, y: 0, width: 10, height: 10, text: "Legacy", opacity: 0.5 }] });
    expect(fromLegacy[0]).toMatchObject({ type: "rectangle", text: "Legacy", opacity: 50 });
    const fromFile = importSceneElements({ type: "inkflow", elements: [{ type: "text", text: "Hello" }] });
    expect(fromFile[0]).toMatchObject({ type: "text", text: "Hello" });
    expect(new Set([...fromArray, ...fromScene, ...fromLegacy].map((entry) => entry.id)).size).toBe(3);
    expect(() => importSceneElements({ elements: [] })).toThrow(/No elements/);
    expect(() => importSceneElements(null)).toThrow(/No elements/);
  });
});
