# Global Engineering Baseline

- **Project Precedence**: Workspace and project-level rules such as `AGENTS.md`, `CLAUDE.md`, `.agents/`, `.claude/`, and `.codex/` always take precedence over this global baseline.
- **Communication**: Match the user's language, defaulting to concise Chinese for Chinese prompts. State verified facts, file paths, and command results directly; mark assumptions explicitly.
- **Code Quality & Minimal Diff**: Keep changes scoped to the request. Avoid duplicating logic, preserve existing unrelated comments/docstrings, and follow the repository's existing conventions.
- **Self-Explanatory**: Make code, documentation, UI copy, commit messages, and replies self-explanatory through clear naming and direct phrasing. Avoid comments, redundant explanations, and parenthetical asides unless a non-obvious special case requires them.
- **Verification Discipline**: Run relevant typechecks, linters, and tests after the final edit before claiming completion. Never report skipped or unverified checks as passing.
- **Safety Boundaries**: Ask for confirmation before destructive operations like `rm -rf`, force push, schema drops, or production mutations, and before exposing or modifying secrets outside the task scope.
