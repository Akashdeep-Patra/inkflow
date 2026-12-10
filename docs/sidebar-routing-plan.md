# Sidebar and Routing Polish — Plan

## Goal

- Make dashboard views route-driven with the router Outlet API.
- Use typed path helpers so links and parsing stay in sync.
- Replace ad-hoc collection action buttons with one Radix dropdown menu.
- Keep the collection action trigger transparent until hover/focus.
- Use consistent modern icons.

## Design

### Routes

| View | Path |
|---|---|
| All scenes | `/` |
| Favorites | `/favorites` |
| Others | `/others` |
| Collection | `/collections/:id` |
| Team | `/team` |
| Settings | `/settings` |
| Developer | `/developer` |
| Scene editor | `/scene/:id` |
| Share link | `/s/:token` |

`src/client/routes.ts` holds `DashboardView`, `viewFromPath`, `pathForView` and `paths`.
`main.tsx` uses `BrowserRouter`, `Routes`, `Route` and an `Outlet` layout.

### Collections sidebar

- One `…` menu per collection, built with `@radix-ui/react-dropdown-menu`.
- Trigger is a ghost icon button: transparent at rest, visible on row hover/focus.
- Menu items use consistent 14px icons and 9px gaps.
- Menu actions: Rename, Delete.

### Lazy loading

- `Dashboard` and `Editor` stay lazy loaded.
- Route changes only render the active dashboard view.
- The `Outlet` layout keeps the router tree in one place.

## Todo

- [x] Install router and Radix dropdown dependencies.
- [x] Add typed route helpers and view parser.
- [x] Wrap the app in `BrowserRouter` with an `Outlet` layout.
- [x] Move dashboard view state to the URL.
- [x] Add one Radix menu for collection actions.
- [x] Make the collection action trigger transparent at rest.
- [x] Add sidebar menu styles and animation.
- [x] Verify desktop layout in the browser (1440×900).
