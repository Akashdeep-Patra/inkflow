# Testing

## Test strategy
- Verify behavior, not implementation details
- Include tests for changed logic, guardrails, and failure paths
- Run the relevant test command and report real results
- Save environment quirks and failure causes with `icm remember "lesson" 04-testing`

## Test files
- Keep tests near the code they cover
- For this project, run `make test` (unit + integration) and `make test-short` (unit only)
- Built-in graph checks: `icm graph update .`, `icm graph query`, and `icm graph export html`
