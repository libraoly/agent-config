---
name: skill-router
description: >-
  Central control-plane routing skill for L2 global skills bundled inside
  skill-router/l2/. Run before non-trivial tasks to lock at most 1 primary L2
  skill and 1-2 auxiliary leaf docs before writing code.
---

# Skill Router

Separate control-plane skill selection from data-plane execution. All routed L2 skills (both custom and external `skills.sh`) are bundled inside `l2/<name>/` with entry files named `GUIDE.md` so L1 auto-discovery stays minimal.

## Phase 1: Control Plane (Route & Lock)

1. **Classify the Request**: Identify the primary intent, tech stack, and task phase (implementation, review, debugging, docs, or UI).
2. **Check Project-Local Skills First**:
   - Inspect workspace directories `.agents/skills/`, `.claude/skills/`, and `.codex/skills/` if present.
   - Project-local skills override global skills for the same scope.
3. **Consult the Routed L2 Catalog**:
   - Read [references/catalog.md](./references/catalog.md) and match by category, `Triggers`, and `Summary` (higher `priority` rows appear first).
4. **Lock the Execution Scope**:
   - Lock **at most 1 primary L2 skill** (`Entry (GUIDE.md)`, path `../l2/<name>/GUIDE.md` relative to `references/catalog.md`, i.e. `l2/<name>/GUIDE.md` relative to this skill) plus **at most 1–2 auxiliary leaf docs** (`Leaf Docs`, resolved relative to `l2/<name>/`), or `none` when no skill fits well.

## Phase 2: Data Plane (Load & Execute)

1. Read the locked primary L2 skill entry using its relative path from [references/catalog.md](./references/catalog.md) (for example `l2/<name>/GUIDE.md` relative to `skill-router/`).
2. Read only the 1–2 selected leaf docs inside `l2/<name>/` (for example `l2/<name>/references/<doc>.md`) when needed for the current step.
3. Execute the task within that locked scope without scanning unrelated skills mid-task; if `none` matched, proceed directly.

## Extending Skills

- Search community skills: `pnpm ext:find <query>`
- Install external skills: `pnpm ext:add <owner/repo> --skill <name>`
- Scaffold a custom skill: `pnpm new-skill <name>` (defaults to `routed`; set `skills.overrides.<name>.exposure = 'direct'` in `meta.ts` only for L1-pinned toolchain skills).
