# Claude Marketplace

Lightweight plugins for Claude Code — easy to install, zero configuration, nothing to build.

## Quick Start

Inside Claude Code, run:

```
# 1. Add the marketplace
/plugin marketplace add Binary-Hype/claude-marketplace

# 2. Install the coding-assistant plugin
/plugin install coding-assistant@binary-hype-dev

# Optional: Magic: The Gathering tools
/plugin install mtg-assistant@binary-hype-dev
```

That's it. Skills, subagents, and hooks are all active immediately.

## Lightweight by design

This plugin doesn't add process or overhead. It enhances what you already do.

- **No extra workflow to learn** — no planning frameworks, no todo mechanics, no dashboards. Just your normal Claude Code session, enhanced.
- **Skills when you need them** — type `/skill-name` and go. Each skill is a focused expert for one task. Use it once, or use it daily.
- **Hooks that protect you automatically** — credential scanning, secret file blocking, unsafe 1Password guard, large-file prevention. They run silently on every action. You only hear from them when something is wrong.
- **Subagents that activate on their own** — code review and security scanning are picked up by Claude automatically. No manual setup needed.
- **Zero configuration** — sensible defaults out of the box. Override anything via `~/.claude/` if you want to, but you don't have to.

## coding-assistant

### Skills

Invoke any skill with `/skill-name`.

**Code Quality** — `/quality-check` · `/test-generator` · `/database-reviewer` · `/merge-conflict-resolver`

**API & Design** — `/api-design`

**Security & Health** — `/dependency-auditor` · `/maintenance-turn`

**Git & Review** — `/promote-pr` · `/commit-message` · `/handoff`

**Task Workflow** — `/caos` · `/jira`

**Overview** — `/code-visualizer`

**Writing** — `/humanizer`

**Planning** — `/grill-me`


### Automatic protections

Hooks run silently in the background — no setup, no invocation:

- Secret file blocking (`.env`, SSH keys, certificates)
- Credential leak scanning on every commit, including `git commit -am` and `git add … && git commit`
- Unsafe 1Password CLI command blocking
- Large source file prevention (800 lines; set `CLAUDE_MAX_FILE_LINES` to change it, `0` turns it off)

### Code review subagents

Subagents are used automatically by Claude when relevant:

- **code-review** — PHP code reviewer, auto-detects Laravel and Shopware 6
- **security-scanner** — OWASP Top 10, framework-specific checks

## mtg-assistant

Magic: The Gathering tools.

**Archidekt** — `/archidekt`: reads your full deck list (private decks too), adds and removes cards, changes quantities and swaps printings. Needs the separate `archidekt` CLI. You log in once in your own terminal with `archidekt login`; a hook keeps the token out of Claude's session.

## Development

```
npx bats coding-assistant/tests mtg-assistant/tests
claude plugin validate --strict .
```

CI runs both on every push and pull request. A plugin's version lives only in its `.claude-plugin/plugin.json`; bump it with every change, otherwise installed copies don't update.

## License

GPL-3.0 — Tobias Kokesch ([Binary Hype](https://binary-hype.com)). The `humanizer` skill is by Siqi Chen, [MIT](coding-assistant/skills/humanizer/LICENSE).
