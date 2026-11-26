# Skill Routing & Discovery

- **Precedence**: Resolve skills in strict order: project-local skills in `.agents/skills/`, `.claude/skills/`, or `.codex/skills/` > global custom skills > global external `skills.sh` skills.
- **When to Route**: If a task spans multiple domains, involves specialized frameworks or workflows, or you are unsure whether a dedicated skill applies, consult `skill-router` and its `references/catalog.md` before starting implementation.
- **Progressive Disclosure**: Read only 1–3 highest-signal matching skills on demand. Do not bulk-load unrelated skills into context, and proceed directly if no skill matches.
