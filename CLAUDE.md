# GovtMatch agent instructions

Read [AGENTS.md](AGENTS.md) for brand, writing, SEO and infrastructure rules.

When the user says **collectjobs**, follow [COLLECTJOBS.md](COLLECTJOBS.md).

## Cache-First Rule

Before using `find`, `grep`, or reading multiple files, read [`.claude/project-cache.md`](.claude/project-cache.md) to locate the exact file(s) needed. Only open files directly relevant to the current task.

## No Full Scans

Never scan the entire repository unless explicitly asked.

## Auto-Update Rule

Whenever you create, rename, delete, or structurally modify a file, route, schema, or component, immediately update ONLY the affected lines in `.claude/project-cache.md` before finishing your response.

## Brevity Rule

Keep `.claude/project-cache.md` dense and under 250 lines — summarize, never paste raw code blocks.
