# Editor configuration audit

Date: 11 December 2026. Tested on the dev server, in the browser, with the
React Compiler build.

## How the test ran

For every shape type the audit made a clean scene, drew one shape, selected
it, then clicked each control in the properties panel. After each click it
read two things:

1. The saved element in IndexedDB (`inkflow` database, `scenes` store): did
   the field change?
2. The rendered SVG layer: did the picture change?

A control passes only when both answers are yes. A control that changes the
data but not the picture is a render bug. A control that changes nothing is a
dead control.

## Results by shape

| Shape | Works | Dead / wrong |
| --- | --- | --- |
| Rectangle | stroke colour, background colour, fill style, stroke width, sloppiness, corners, opacity, layers front/back, duplicate, lock, delete | stroke style (data only, no dash in the picture); Forward/Backward wrong |
| Diamond | same as rectangle | same as rectangle |
| Ellipse | stroke, background, fill style, width, sloppiness, opacity | corners (no effect), stroke style (no dash) |
| Arrow | stroke colour, width, sloppiness, opacity, start arrowhead (all 5), end arrowhead (all 5) | stroke style (no dash), corners (no effect) |
| Line | stroke colour, width, sloppiness, opacity | stroke style (no dash), corners (no effect) |
| Text | stroke colour, font family (Hand/Normal/Code), font size, align, opacity | stroke width, stroke style, sloppiness and corners do nothing; empty font size box sets size 0 and the text disappears |
| Frame | stroke colour, fill colour | stroke width, stroke style, sloppiness, corners and fill style are ignored: the frame always draws as a 1.5px dashed rect with a solid fill |
| Free draw | stroke colour, width, opacity | stroke style, sloppiness and corners do nothing |

Not covered: image and web embed (they need a file pick or an external page).

## Issues

### P0 — broken rendering and lost data

1. **Dashed and dotted strokes never draw.** The style is saved, but every
   path is emitted without `stroke-dasharray`. Checked: `dash=null` for solid,
   dashed and dotted; the SVG hash does not change when the setting changes.
   This affects shapes, arrows, lines and every export (PNG, SVG, PDF,
   thumbnails).
   Cause: `pathsMarkup` in `src/client/lib/render.ts` drops the dash array.

2. **Frame ignores most of its settings.** Stroke width, stroke style,
   sloppiness, corners and fill style do nothing. The renderer uses a fixed
   1.5px dashed rectangle and a solid fill.
   Cause: the `frame` branch of `renderElement` hardcodes the stroke.

3. **Empty font size turns text invisible.** Clearing the number box writes
   `fontSize: 0`. The box then shows `0`, and the text (or shape label)
   cannot be seen or selected. There is no clamp to the 8–120 range.
   Cause: `Number(e.target.value)` in the Text section of the properties
   panel.

4. **"Forward" and "Backward" are copies of "Bring to front" and "Send to
   back".** With three shapes the order went from `[a,b,c]` to `[a,b,c]` for
   Forward (already top) and jumped the selected shape from top to bottom for
   Backward, not one step.
   Cause: the buttons rebuild the whole list in the properties panel instead
   of calling `shiftLayer(1)` / `shiftLayer(-1)`.

### P1 — controls that cannot do anything

5. **Corners is shown for shapes that have no corners setting.** It appears
   for arrow, line, text, free draw, ellipse, diamond and frame. Only the
   rectangle uses `roundness`. For the ellipse and diamond the setting is
   stored but never drawn.

6. **Text shows stroke width, stroke style, sloppiness and corners.** None of
   them touch glyphs. Only the stroke colour, font and align work.

7. **Free draw shows stroke style, sloppiness and corners.** All are ignored
   by the freehand renderer.

8. **Multi-selection writes fields a shape cannot use.** Selecting a
   rectangle and an arrow, then picking a fill, set `backgroundColor` and
   `fillStyle` on the arrow too. No picture change, but the data is now
   misleading and it travels into exports and saved packs.

### P2 — missing or unclear controls

9. **Two buttons named "Sharp".** "Sloppiness" and "Corners" both use the
   words Sharp/Sketchy/Loose and Sharp/Round with no `aria-label`, so they
   cannot be told apart by assistive tech, tests, or a quick read.
10. **Arrowhead rows have no visible Start/End label.** Only the tooltip says
    which end a row changes.
11. **Text has no bold, italic, letter spacing or line height control.**
    The element model and the renderer already support all four.
12. **Hachure gap has no control.** The field exists on every element and in
    the tool defaults.
13. **The toolbar font menu and the panel disagree.** The toolbar lists only
    the decorative fonts; Hand, Normal and Code are panel-only.
14. **No align or distribute for a multi-selection.** The parity plan lists
    this as missing too.
15. **Text resize leaves a stale box.** Changing the font size redraws the
    glyphs but leaves `height` (and a fixed `width`) at the old value, so the
    selection box no longer matches the text.

## Plan

### Phase 1 — make the picture match the data (P0)

1. Emit `stroke-dasharray` from `strokeDash(el)` for every stroked path in
   `pathsMarkup`. Keep the dash pattern out of the fill paths. Apply it to
   arrowheads as well, so a dashed arrow reads as one object.
2. Rewrite the `frame` branch of `renderElement`: use `strokeColor`,
   `strokeWidth`, `strokeStyle` (via the same dash helper), `roundness` and
   `backgroundColor` plus `fillStyle`. Keep the light grey default only when
   the user has not set a colour.
3. Guard the font size box: ignore empty and non-numeric input, clamp 8–120,
   and keep the last good value in the box. Apply the same guard to any
   number input added later.
4. Wire the layer buttons to `shiftLayer(1)` and `shiftLayer(-1)`; keep
   "Bring to front" and "Send to back" as they are.

Check for each item: change the control, read the element and the SVG, and
confirm both the data and the picture changed. Add one browser test per item.

### Phase 2 — show only controls that work (P1)

5. Add one capability table, for example
   `src/client/lib/capabilities.ts`, that says which style sections each
   element type supports. Use it for both the panel sections and the style
   patch, so a control cannot appear where it has no effect and a mixed
   selection only patches the shapes that can take the value.
6. Sections to add to the table: stroke width, stroke style, sloppiness,
   corners, background, fill style, arrowheads, text.
   Rectangle: all but text/arrowheads. Diamond: all but corners/text.
   Ellipse: all but corners/text. Arrow and line: stroke, width, style,
   sloppiness, arrowheads (arrow only), opacity. Text: stroke colour only,
   plus its own font section. Free draw: stroke, width, opacity. Frame:
   stroke, width, style, corners, background, fill style, text label.
   Image and embed: opacity only.
7. Rename the two sloppiness/corner rows and give every button a unique
   `aria-label` ("Corner sharp", "Corner round", "Sloppiness sharp", …).
   Put a small "Start" and "End" label on the arrowhead rows.
8. When a multi-selection contains shapes that cannot take a value, apply it
   only to the shapes that can, and say so in the panel header.

### Phase 3 — finish the text and frame controls (P2)

9. Add bold, italic, letter spacing and line height to the Text section, and
   a hachure gap slider to Background. All four fields already exist and are
   rendered.
10. Recompute `width`/`height` for a text element when its font size, family,
    weight, spacing or line height changes, so the box follows the glyphs.
11. Put the same font list in the toolbar menu and the panel (Hand, Normal,
    Code, then the decorative fonts).

### Phase 4 — selection tools (P2, separate feature)

12. Align left/centre/right/top/middle/bottom and distribute horizontally and
    vertically for a multi-selection.

### Phase 5 — regression net

13. Add a browser test that walks the shape × control matrix from the table
    above and fails when a click changes neither the element nor the SVG.
    Keep it fast by testing one control per style group and the full
    arrowhead set.

## Notes

- Data integrity is fine: every click did update the element (except the
  dead controls, which correctly left data alone). The problems are in the
  drawing step and in which controls the panel offers.
- Both bugs the user saw with the arrow are real: stroke style does not
  draw, and the Corners control for an arrow is pointless.
