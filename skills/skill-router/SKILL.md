---
name: skill-router
description: >-
  Central routing skill for discovering and selecting the right global custom or
  third-party (skills.sh) skills across Antigravity, Claude Code, and Codex.
  Use when a task spans multiple domains, involves specialized tooling/workflows,
  or when unsure which skill applies.
---

# Skill Router

Use this skill to locate and load the highest-signal skills on demand without bloating context.

## Routing Protocol

1. **Classify the Request**: Identify the primary intent, tech stack, and task phase (e.g., implementation, review, debugging, docs, UI).
2. **Check Project-Local Skills First**:
   - Inspect workspace directories (`.agents/skills/`, `.claude/skills/`, `.codex/skills/`) if present.
   - Project-local skills always override global skills with the same scope.
3. **Consult the Global Catalog**:
   - Read [references/catalog.md](./references/catalog.md) to scan all enabled global custom and external (`skills.sh`) skills grouped by category.
4. **Select & Load Progressively**:
   - Pick **1–3** highest-signal matching skills (precedence: project-local > custom > external, respecting any higher explicit priority in the catalog).
   - Read each selected skill's `SKILL.md` (and only its needed `references/`).
   - If no skill matches well, proceed directly without forcing a skill.
5. **Extending with Community Skills (`skills.sh`)**:
   - When the user asks to find or adopt new external skills not yet in the catalog, guide them to search with `pnpm ext:find <query>` and install with `pnpm ext:add <owner/repo> --skill <name>`.
