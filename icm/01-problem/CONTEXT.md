# Problem

## Goal
Describe the problem this project solves and what success looks like.

## Constraints
- Works with any agent harness (Claude Code, Cursor, Codex, Gemini CLI, others)
- Plain files are the source of truth: `icm/`, `graphify-out/memory/LESSONS.md`, and `graphify-out/graph.json`
- Single Go binary works on macOS, Linux, and Windows with no runtime dependencies
- Built-in Go graph engine covers extraction, visualization, queries, and exports
- No database, API key, or network calls (optional local `icm mcp` over stdio is allowed)

## Starting Point
Run `icm init` in the repo root, then `icm session` to load rules and saved lessons. Run `icm graph update .` to build the local graph.
