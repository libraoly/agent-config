import type { AgentConfigMeta } from './scripts/lib/types.ts'

export const meta: AgentConfigMeta = {
  // 首批启用的目标 Agent（可扩展为 'opencode' | 'cursor' | 'gemini-cli'）
  agents: ['antigravity', 'claude-code', 'codex'],

  rules: {
    commonDir: 'rules/common',
    agentsDir: 'rules/agents',
    localDir: 'rules/local',
    // 超过某 Agent 单文件字节上限的 80% 发出预警，超过 100% 报错阻止静默截断
    warnBudgetRatio: 0.8,
  },

  skills: {
    customDir: 'skills',
    externalDir: '.agents/skills',
    // 'error'（默认，防静默遮蔽）或 'custom-wins'
    conflictPolicy: 'error',
    // 可选：指定某技能仅分发给特定 Agent 或禁用，例如：
    // overrides: { 'my-claude-only-skill': { agents: ['claude-code'] } }
    overrides: {},
  },

  // 声明期望安装的第三方社区技能包（pnpm setup / ext:restore 会自动补齐未锁定的声明项）
  // 日常也可直接通过 `pnpm ext:add <owner/repo> --skill <name>` 维护 skills-lock.json
  external: [
    { source: 'vercel-labs/skills', skills: ['find-skills'] },
    { source: 'anthropics/skills', skills: ['skill-creator'] },
  ],

  router: {
    skillName: 'skill-router',
    catalogPath: 'skills/skill-router/references/catalog.md',
    categories: [
      { id: 'workflow', title: 'Workflow & Engineering', description: '通用开发流、PR/Review、规划与排障' },
      { id: 'frontend', title: 'Frontend & UI', description: 'Web 前端、框架、样式与交互设计' },
      { id: 'backend', title: 'Backend & Infra', description: '服务端、数据库、API 与部署运维' },
      { id: 'docs', title: 'Docs & Knowledge', description: '文档编写、调研与知识整理' },
      { id: 'general', title: 'General & External', description: '未显式归类的社区或通用技能' },
    ],
    // 为任意自建或第三方 Skill 补充路由分类、触发关键词、优先级，无需修改第三方 Skill 源码
    routing: {
      'find-skills': {
        category: 'workflow',
        triggers: ['find skill', 'discover', 'skills.sh'],
        priority: 10,
      },
      'skill-creator': {
        category: 'workflow',
        triggers: ['create skill', 'SKILL.md', 'eval', 'benchmark'],
        priority: 10,
      },
    },
  },
}
