# Reflection

## What worked
- ICM folders provided clear sequencing
- Plain-file lessons persisted context across sessions and agents
- The built-in Go graph engine added code and doc exploration without extra runtimes

## Improvements
- Add project-specific details to each `CONTEXT.md`
- Keep lessons short, specific, and reusable
- Review the 100-line `LESSONS.md` window and remove stale or sensitive notes
- Rebuild the graph after large changes and review `GRAPH_REPORT.md`

## Lessons learned
Save one lesson per stage with `icm remember "lesson" <stage>`, then run `icm clean`.
The next session, or another agent in this repo, reads the same files through `icm session` or `icm recall`.
