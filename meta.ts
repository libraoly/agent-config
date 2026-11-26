import type { AgentConfigMeta } from './scripts/lib/types.ts'

export const meta: AgentConfigMeta = {
  agents: ['antigravity', 'claude-code', 'codex'],

  rules: {
    commonDir: 'rules/common',
    agentsDir: 'rules/agents',
    localDir: 'rules/local',
    warnBudgetRatio: 0.8,
  },

  skills: {
    customDir: 'skills',
    externalDir: '.agents/skills',
    conflictPolicy: 'error',
    overrides: {},
  },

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
    routing: {
      'agents-md': {
        category: 'workflow',
        triggers: ['AGENTS.md', 'project guideline', 'workspace guideline', 'package guideline'],
        priority: 10,
      },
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
