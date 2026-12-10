# Editor actions and the command palette

All editor commands live in one typed record in `src/client/components/Editor.tsx`.

- `EditorActionId` is a union of every action id.
- `actions` is typed as `Record<EditorActionId, EditorActionDef>`, so TypeScript
  fails if an id has no definition.
- The command palette is built from `Object.values(actions)`. Every defined
  action appears in the palette with its label, hint, keywords, shortcut, icon
  and group. The palette also lists every tool from `src/client/lib/tools.ts`.
- The top bar menu calls `runAction('id')`. New buttons must use an existing id
  or add a new one to the union and the record.

## Add a new action

1. Add the id to `EditorActionId`.
2. Add its entry to `actions` (label, hint, keywords, icon, group, action).
3. Use `runAction('newId')` in the UI. Do not call the handler directly.

If step 2 is skipped, the type check fails. If the UI is wired with
`runAction`, the palette already has the action.

## Sizes and tokens

Controls use the shared scale in `src/client/style.css`:

- Heights: `--control-xs` 24, `--control-sm` 28, `--control-md` 32,
  `--control-lg` 36, `--control-xl` 40.
- Radii: `--radius-sm` 6, `--radius-md` 8, `--radius-lg` 10.
- Space between controls: `--control-gap` 8.

Buttons, icon buttons, inputs, the search box and the editor tool bar all use
these tokens.
