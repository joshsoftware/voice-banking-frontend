# Skills index — voice-banking-frontend

Single source of truth: `.claude/skills/`. Cursor reads each skill through a thin rule in `.cursor/rules/skill-<name>.mdc`; add one when you add a skill.

## Project-specific (authored here)
`voice-banking-frontend` — wins over imported skills on conflict.

## Imported from [joshsoftware/react-ai-skills](https://github.com/joshsoftware/react-ai-skills)
Data/testing/perf: `tanstack-services`, `query-client-setup`, `constants-organization`, `testing-patterns`, `bfsi-test-pattern`, `perf-tuning`, `bfsi-perf-react`, `bfsi-perf-real-time`, `bfsi-perf-virtualize-list`
BFSI/UX: `bfsi-pii-field`, `bfsi-error-message`, `bfsi-i18n-key`, `bfsi-protected-route`, `bfsi-compliance-check`
Discipline: `bfsi-no-fabrication`, `bfsi-verify-backend`

## Deliberately not imported (assume axios / Zustand / shadcn / react-hook-form / `src/features`, absent here)
`axios-auth`, `bfsi-feature`, `bfsi-form`, `bfsi-data-table`, `bfsi-confirm-modal`, `bfsi-api-endpoint`, `bfsi-encrypt-helper`, `bfsi-design-system`, `bfsi-zustand-store`, `bfsi-commit` (conflicts with the no-git-commits rule), plus its hooks/agents/commands.

## Upstream language-neutral skills worth adding later
`getsentry/skills`: `code-review`, `find-bugs`, `security-review`.
