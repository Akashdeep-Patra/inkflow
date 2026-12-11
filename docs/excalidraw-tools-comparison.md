# Excalidraw and Inkflow: tool and shape comparison

Date: 11 December 2026. Excalidraw tool list taken from its source
(`TOOL_TYPE` and `ARROW_TYPE` in `packages/common/src/constants.ts`).

## Tools

| Excalidraw tool | Inkflow | Status |
| --- | --- | --- |
| Selection | Selection (V) | same |
| Lasso | Lasso (Q) | same |
| Rectangle | Rectangle (R) | same |
| Diamond | Diamond (D) | same |
| Ellipse | Ellipse (O) | same |
| Arrow | Arrow (A) | same, plus arrow types below |
| Line | Line (L) | same, plus arrow types below |
| Free draw | Draw (P) | same |
| Text | Text (T) | same |
| Image | Insert image (9) | same |
| Eraser | Eraser (E) | same |
| Hand | Hand (H) | same |
| Frame | Frame (F) | same |
| Web embed | Web embed (8) | same |
| Laser pointer | Laser pointer (K) | same |
| Bucket fill | Bucket fill (B) | same |
| Sticky note | Sticky note (S) | added in this change |
| Autoshape (draw to shape) | Draw to shape (Shift+X) | same, as a toggle instead of a tool |
| Magic frame (AI) | none | not planned: it needs an AI service |

## Arrow options

| Excalidraw | Inkflow | Status |
| --- | --- | --- |
| Arrow type: sharp | Arrow type: Sharp | added |
| Arrow type: round | Arrow type: Round | added |
| Arrow type: elbow | Arrow type: Elbow | added |
| Multi-point arrows (bend points) | Drag a segment midpoint to add a bend; drag a bend to move it; double-click a bend to remove it | added |
| Arrowheads: arrow, bar, dot, triangle, none | same five, start and end | same |
| Arrow binding to shapes | startBinding / endBinding | same |
| Arrow labels | double-click an arrow | same |
| Rounded joints on a sharp arrow | not used: the Round type does this | covered by Round |

## Shape options

| Excalidraw | Inkflow | Status |
| --- | --- | --- |
| Stroke colour | yes | same |
| Background colour and transparent | yes | same |
| Fill style: hachure, cross-hatch, solid | same three | same |
| Stroke width: thin, bold, extra bold | 1, 2, 4 | same |
| Stroke style: solid, dashed, dotted | same three | data works; drawing is broken (see the audit) |
| Sloppiness: architect, artist, cartoonist | Sharp, Sketchy, Loose | same |
| Edges: sharp, round | Corners: Sharp, Round (rectangle only) | same |
| Opacity | 10–100 | same |
| Layers: front, back, forward, backward | same four | Forward/Backward are wrong (see the audit) |
| Lock | Lock and scene lock | same |
| Duplicate, delete | same | same |

## Text options

| Excalidraw | Inkflow | Status |
| --- | --- | --- |
| Font family | 10 families | same |
| Font size | number box 8–120 | same, but an empty box sets 0 (see the audit) |
| Text align | left, centre, right | same |
| Vertical align | top, middle, bottom | model only, no control |
| Line height | model only, no control | missing |
| Letter spacing | model only, no control | missing |
| Bold, italic | model only, no control | missing |

## Still missing, in order of value

1. Fix the render bugs from `docs/editor-config-audit.md`: dashed strokes,
   frame settings, font size guard, Forward/Backward.
2. Show only the controls that work for each shape (the capability table in
   the audit plan).
3. Text: bold, italic, line height, letter spacing, vertical align.
4. Align and distribute for a multi-selection.
5. Image crop, element links, groups, frame clipping.
6. Charts and Mermaid import are already present in the code; check them
   against Excalidraw before adding more.

## What this change added

- `arrowType` on every element: `sharp`, `round` or `elbow`.
- `routePoints()` in `src/client/lib/render.ts` builds the drawn points:
  raw for sharp, sampled quadratic corners for round, right-angle routing
  for elbow. Arrowheads follow the routed end, so an elbow arrow points the
  right way.
- Bend points: drag a segment midpoint to add one, drag a bend to move it,
  double-click a bend to remove it. Endpoint drags keep the bends.
- The properties panel has an Arrow type row for arrows and lines, above
  Sloppiness.
- Corners now shows only for rectangles, where it does something.
- Sticky note tool (S): a 180×180 paper note with centred text, its own
  fill colour and the normal text editor.
- Fixed: arrows, lines and free draws with points above or left of their
  origin were drawn shifted away from their own selection box.
