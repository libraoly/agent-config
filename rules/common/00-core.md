# Global Engineering Baseline

- **Project Precedence**: Workspace/project-level rules (`AGENTS.md`, `CLAUDE.md`, `.agents/`, `.claude/`, `.codex/`) always take precedence over this global baseline.
- **Communication**: Match the user's language (default to concise Chinese for Chinese prompts). State verified facts, file paths, and command results directly; mark assumptions explicitly.
- **Code Quality & Minimal Diff**: Keep changes scoped to the request. Avoid duplicating logic, preserve existing unrelated comments/docstrings, and follow the repository's existing conventions.
- **Verification Discipline**: Run relevant typechecks, linters, and tests after the final edit before claiming completion. Never report skipped or unverified checks as passing.
- **Safety Boundaries**: Ask for confirmation before destructive operations (`rm -rf`, force push, schema drops, production mutations) or exposing/modifying secrets outside the task scope.
