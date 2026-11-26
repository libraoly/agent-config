# Skill Routing & Discovery

- **Precedence**: Resolve skills in strict order: **Project-local skills** (`.agents/skills/`, `.claude/skills/`, `.codex/skills/`) > **Global custom skills** > **Global external (`skills.sh`) skills**.
- **When to Route**: If a task spans multiple domains, involves specialized frameworks/workflows, or you are unsure whether a dedicated skill applies, consult `skill-router` (and its `references/catalog.md`) before starting implementation.
- **Progressive Disclosure**: Read only 1–3 highest-signal matching skills on demand. Do not bulk-load unrelated skills into context, and proceed directly if no skill matches.
