import { describe, expect, it } from "vitest";
import { blobToBase64, buildSceneExport, slideGroups } from "../../src/client/lib/export";
import { elementFromInput } from "../../src/client/lib/agentOps";

const box = elementFromInput({ type: "rectangle", x: 0, y: 0, width: 120, height: 80, text: "Plan" });
const text = elementFromInput({ type: "text", x: 10, y: 100, width: 200, height: 30, text: "Hello" });

describe("scene export builders", () => {
  it("builds JSON and .inkflow payloads without downloading", async () => {
    const json = await buildSceneExport({ elements: [box], appState: { theme: "light" }, format: "json" });
    expect(json).toMatchObject({ format: "json", mimeType: "application/json", encoding: "utf8", filename: "scene.json" });
    const parsed = JSON.parse(json.content) as { type: string; elements: unknown[]; appState: { gridSize: unknown } };
    expect(parsed.type).toBe("inkflow");
    expect(parsed.elements).toHaveLength(1);
    expect(parsed.appState.gridSize).toBeNull();

    const inkflow = await buildSceneExport({ elements: [box], appState: {}, format: "inkflow" });
    expect(inkflow.filename).toMatch(/^inkflow-scene-.*\.inkflow$/);
    expect(JSON.parse(inkflow.content).elements).toHaveLength(1);
  });

  it("builds SVG text and rejects empty raster exports", async () => {
    const svg = await buildSceneExport({ elements: [box, text], appState: {}, background: "#ffffff", format: "svg" });
    expect(svg.mimeType).toBe("image/svg+xml");
    expect(svg.encoding).toBe("utf8");
    expect(svg.content).toContain("<svg");
    expect(svg.content).toContain("Plan");
    expect(svg.content).toContain("Hello");
    await expect(buildSceneExport({ elements: [], appState: {}, format: "png" })).rejects.toThrow(/nothing to export/i);
  });

  it("groups slides by frame and falls back to one slide", () => {
    expect(slideGroups([])).toEqual([]);
    expect(slideGroups([box])).toHaveLength(1);
    const frame = elementFromInput({ type: "frame", x: 0, y: 0, width: 500, height: 400, text: "Slide" });
    const inside = elementFromInput({ type: "rectangle", x: 30, y: 30, width: 80, height: 40 });
    const outside = elementFromInput({ type: "rectangle", x: 900, y: 900, width: 80, height: 40 });
    const groups = slideGroups([frame, inside, outside]);
    expect(groups).toHaveLength(2);
    expect(groups[0]!.map((el) => el.id)).toEqual([frame.id, inside.id]);
    expect(groups[1]!.map((el) => el.id)).toEqual([outside.id]);
  });

  it("encodes blobs to base64 in Node and browsers", async () => {
    expect(await blobToBase64(new Blob(["hi"]))).toBe("aGk=");
  });
});
