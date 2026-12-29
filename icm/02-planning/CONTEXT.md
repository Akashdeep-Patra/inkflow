# Planning

## Goal

Turn the installable local package into the full design in `docs/native-app-mcp-design.md`:
a single instance, local-only HTTP URL, an MCP server over that instance, and all UI features controlled through MCP. Inkflow is a Bun package served in the browser, not an Electron app.

## Done

- Design doc with architecture, MCP tool catalog, security, and branded domain notes.
- Node CLI entry, command registry, file store, static web server, MCP adapter over Streamable HTTP.
- Unit, integration, and load tests for the scaffold.

## Remaining plan

Phase 1 - File-backed storage.
- Done for the scaffold: `FileSceneStore` writes scene JSON files under the data root (override with `INKFLOW_DATA_DIR`).
- Keep `.inkflow` JSON scene files and the existing backup format.
- Add tests for save, load, and restore.

Phase 2 - Full command parity.
- Data-level commands added: export_scene, import_scene, create_backup, restore_backup, list_library, save_to_library, insert_from_library, get_settings, set_settings.
- Keep one command registry so UI and MCP cannot drift.

Phase 3 - Browser API parity.
- Done: the browser UI and MCP call the same command registry in the local Bun server over loopback HTTP. There is no Electron preload or IPC layer.

Phase 4 - MCP bridge and auth.
- Done: stdio bridge at src/server/mcpStdio.ts forwards JSON-RPC to the local HTTP MCP endpoint, using ~/.inkflow/instance.json for port and token.
- Add a local token, bind to `127.0.0.1`, validate Origin and Host.
- Add Origin validation and token checks.

Phase 5 - Security and branded domain.
- Done: loopback bind, `Origin` rejection when an Origin is present and not allowed, and optional bearer token.
- Keep the fixed port as default.
- Done: opt-in branded local domains (`inkflow.com`, `inkflow.app`, `inflow.com`, `inflow.app` and subdomains) with a reverse-proxy gateway on `--domain-port`, Host/Origin checks, HTTP and WebSocket forwarding, tests, and docs.

Phase 6 - Tests.
- Unit tests for every command and store method.
- Load test for scene/node operations.
- Integration test for HTTP and MCP end to end.
- Playwright E2E for the browser UI, MCP call, and export.

## Parallelization

Use isolated specialized agents for:
- Storage and persistence.
- Command parity.
- Node CLI static serving.
- MCP bridge and auth.
- Security and domain.
- Tests.

A planner agent checks the whole plan at the end.
