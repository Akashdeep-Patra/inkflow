# Inkflow

A responsive collaborative whiteboard with cloud scenes, collections, sharing,
comments, presentations, libraries, keyboard shortcuts, accessibility features,
modern exports and a REST API.
See `docs/plan.md` for the researched feature spec and the build status.

## Start and check

```sh
bun install
bun run dev
bun test
bun run typecheck
bun run build
```

Open the URL printed by Vite. The server binds to `0.0.0.0` for Cloud previews
and runs the Worker with a local D1 database. With no auth configuration on a
loopback origin, one clearly labelled local preview identity is used. This
fallback never applies on a hosted origin or to incomplete sign-in config.

## Layout

- `src/client/main.tsx` — routing, session and workspace loading, landing.
- `src/client/components/Editor.tsx` — the canvas editor and its panels.
- `src/client/components/Dashboard.tsx` — scenes, collections, team, settings, developer.
- `src/client/lib/` — geometry, SVG renderer, diagram parsers, export helpers.
- `src/worker/app.ts` — session API, public share API and REST v1.
- `src/worker/db.ts` — the D1 schema and row mapping.
- `src/shared/types.ts` — types shared by browser and server.

All queries bind parameters and scope rows by workspace membership. Schema
initialization is idempotent. Scene writes check the client version and answer 409
when another tab saved first.

## Publish with Freebuff

When the user requests publishing, use the Publish button, or Sites tools:

1. Create/inspect the site and target preview first.
2. Enable Sign in with Freebuff using `sites_enable_auth`. For local login
   testing, supply the dev server's loopback origin and use only the returned
   development configuration locally. Never invent or reuse a client ID.
3. Provision Sites database storage as `DB` using `sites_add_storage`.
4. Build and deploy with `sites_deploy` and `deploy.json`. Sites injects the
   reserved `FREEBUFF_CLIENT_ID`, `FREEBUFF_ISSUER` and `APP_ORIGIN` bindings.
   No application secret or separate cloud account is needed.

Read `node_modules/@freebuff/auth/AGENTS.md` before changing sign-in. The SDK
wraps requests before API/static fallbacks and forwards refreshed session
cookies. Never derive the canonical origin from a request Host. Private routes
authenticate every request, key records by `sub`, reject foreign-origin
mutations and return private/no-store responses. Missing setup is an error,
never anonymous access to hosted data.

Scene images are stored inline as data URLs. Add Sites' `FILES` storage before
accepting large uploads. For live collaboration, use Sites' managed realtime
tools instead of adding a separate backend. For SSR requirements, adapt the
same project with Sites' supported Next/OpenNext path rather than asking the
user to select another template.

## Verify before publishing

`bun test` uses a real local D1 database through Miniflare to verify scenes,
collections, comments, sharing, invites, API keys, two-user isolation, signed-out
refusals, origin checks and validation. Test identities are injected into the app
factory only; the shipped Worker always uses the SDK. Also test the built Worker in workerd with its assets/bindings.
After provisioning, verify actual Freebuff sign-in, callback, refresh and
sign-out in a browser, plus two real accounts' isolation. Unit identities and
a successful redirect do not prove the hosted login flow works. Publishing
and real-account checks require the owner's authorization and setup.
