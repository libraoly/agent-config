# Codex CLI Global Preferences

- **Execution & Sandbox**: Work cleanly within the workspace sandbox; run targeted checks to verify every code change before concluding.
- **Explicit Skill Invocation**: Honor `$skill-name` mentions and direct L1 skills directly; otherwise run `$skill-router` before non-trivial tasks to lock 1 primary skill and up to 2 leaf docs.
- **Focused Diffs**: Prefer small, self-contained patches and deterministic verification commands.
