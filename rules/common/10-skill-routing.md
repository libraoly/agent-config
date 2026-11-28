# Skill Routing & Discovery

- **Control Plane First (Pre-Flight Routing)**: Before starting non-trivial implementation, refactoring, architecture, debugging, or documentation work, run a lightweight routing pass before writing code:
  1. Check project-local skills (`.agents/skills/`, `.claude/skills/`, `.codex/skills/`) and any directly matching or explicitly invoked direct global skill first.
  2. Otherwise read `skill-router` (`SKILL.md` + `references/catalog.md`) to lock **at most 1 primary L2 skill** (`GUIDE.md`) and **at most 1–2 auxiliary leaf docs** (`references/*.md`).
  3. Skip routing only for trivial one-step requests such as direct factual questions or single-line typo fixes.
- **Data Plane Execution**: Load only the locked primary skill file and selected leaf docs, then execute without bulk-loading unrelated skills. Proceed directly if no skill matches.
- **Precedence**: Project-local skills > Direct global skills > Routed L2 skills (custom > external).
