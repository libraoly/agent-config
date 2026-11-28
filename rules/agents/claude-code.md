# Claude Code Global Preferences

- **Workflow**: Favor direct, minimal edits with focused shell verification rather than speculative broad refactors.
- **Skills & Slash Commands**: Honor `/skill-name` explicit invocations and direct L1 skills first; otherwise run `skill-router` before non-trivial tasks to lock 1 primary skill and up to 2 leaf docs.
- **Context Hygiene**: Keep global instructions concise and avoid loading large reference files unless needed for the current file/task.
