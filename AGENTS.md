# Claude Marketplace - Development Guide

This repository contains Claude Code plugins that provide specialized skills for software development workflows.

## Project Structure

This is a marketplace repository for Claude Code plugins created by Binary Hype (Tobias Kokesch).

### Plugins

1. **coding-assistant** - Lean coding assistance focused on code quality, security, and correctness
2. **mtg-assistant** - Magic: The Gathering assistant; manages Archidekt decks through the `archidekt` CLI

## Plugin: coding-assistant

**Location:** `./coding-assistant`
**Version:** see `.claude-plugin/plugin.json`

A lean coding assistant providing expert guidance on code quality, security, and correctness.

### Skills

1. **quality-check**: Quality screen for code changes covering design pattern appropriateness, readability, SOLID/DRY principles, common performance anti-patterns, and dead code. Defaults to unstaged git changes plus untracked files; accepts explicit file paths or diff ranges as alternative scope. Diff-level only — not a full performance audit and not a full-codebase dead-code pipeline.

2. **test-generator**: Writes and runs Laravel tests with Pest in the style of the project's existing suite: checks the framework, conventions and test database first, picks the behaviours worth testing, runs the tests and reports bugs instead of weakening assertions.

3. **api-design**: REST API design patterns including resource naming, status codes, pagination, filtering, error responses, versioning, and rate limiting for production APIs. Includes implementation examples for Laravel and plain PHP.

4. **merge-conflict-resolver**: Analyzes conflicts from merge, rebase, cherry-pick, revert or stash. Detects which operation is running (ours/theirs are swapped in a rebase), compares both sides with the common ancestor, recommends a resolution per conflict with a risk level, and applies it after approval.

5. **dependency-auditor**: Read-only audit of Composer, npm, Yarn and pnpm dependencies for vulnerabilities (CVEs), outdated and abandoned packages, license problems and unused packages. DDEV-aware; ranks findings by actual exposure.

6. **database-reviewer**: Reviews SQL, schemas, migrations and Eloquent queries for MySQL, MariaDB and PostgreSQL. Identifies the database and version first, verifies with query plans where possible, and covers performance, locking, zero-downtime migrations, integrity and access.

7. **humanizer**: Removes signs of AI-generated writing from text. Based on Wikipedia's "Signs of AI writing" guide. Detects and fixes patterns including inflated symbolism, promotional language, superficial -ing analyses, vague attributions, em dash overuse, rule of three, AI vocabulary words, negative parallelisms, and excessive conjunctive phrases. Use when editing or reviewing text to make it sound more natural and human-written. By Siqi Chen (blader/humanizer), MIT.

8. **promote-pr**: Creates a pull/merge request for the current branch. With no argument (`/promote-pr`) it targets `main`; with a branch argument (`/promote-pr staging`) it targets that branch exactly. Title label follows the target: `(production)` for `main`/`master`/`develop`, `(staging)` for `staging`/`stage`/`testing`, none otherwise. Extracts the ticket key (Jira or CAOS, `TIC-1337` or `TIC_1337`) from the branch name, ignores lookalikes such as `PHP-8`, and prompts when it is missing or unclear. Idempotent: reports an existing open PR for the same source→target pair instead of creating a duplicate. Supports GitHub (`gh`) and GitLab (`glab`), auto-detected from the origin remote URL.

9. **grill-me**: Interview the user relentlessly about a plan or design until reaching shared understanding, resolving each branch of the decision tree. Use when user wants to stress-test a plan, get grilled on their design, or mentions "grill me".
10. **commit-message**: Writes a commit message for the staged changes, shows it for approval, then commits. Imperative subject of at most 50 characters, bulleted body, no AI attribution. Never stages files.

11. **handoff**: Compacts the current conversation into a temporary handoff document for another agent, including suggested skills and references to existing artifacts while redacting sensitive information.

12. **jira**: Reads and writes Jira Cloud tickets from the terminal using the Atlassian CLI (`acli`) instead of MCP or WebFetch. Triggers on Jira/Atlassian URLs, ticket keys (`TIC-214`), and filter links; bare keys that belong to a CAOS project go to the `caos` skill; parses the key/filter-id from the reference, preflights `acli` availability and auth, then performs full read+write via `acli jira workitem` (view, search, edit, comment, transition, create) and `acli jira filter`. Falls back to install/auth guidance or pasted content when `acli` is unavailable, and guards destructive ops (delete/archive) behind confirmation.

13. **maintenance-turn**: Runs a full maintenance pass over one or more projects in a fixed order — update packages, baseline tests, cleanup, full tests, manual browser test on a freshly reset and seeded local environment. Cleanup fans out read-only surveys (dead code, inconsistencies, DRY, readability) with `file:line` evidence, handles user-named inconsistencies directly, verifies each premise, and applies fixes through scoped fork agents with disjoint file ownership. DDEV-aware, respects committed project rules and cross-repo mirror regions, never types passwords in the browser, and leaves everything uncommitted.

14. **code-visualizer**: Builds an interactive, offline `code-map.html` in the repo root showing the project's own code — most used, biggest and most connected classes/files, dependency links, entry points (routes, commands, subscribers, jobs) and Claude-traced data flows. A bundled zero-dependency Node script detects frameworks from manifests only, then scans strictly the include roots agreed with the user; `vendor/`, `node_modules/`, build output, tests and secret files are always skipped and framework references fold into external nodes. Asks whether third-party plugins (Shopware `custom/plugins`, WordPress plugins/themes) should be included, with a one-click option to ignore the whole folder. The page shows the commit (short hash and title) it was built from. A re-run is an update: it overwrites the existing map, reuses the earlier scope and annotations, and refreshes only summaries and flows touched by files changed since the last map's commit. Supports PHP and JS/TS/Vue.

15. **caos**: Works a Codeäffchen OS (CAOS) card end to end through the CAOS MCP tools. Creates the card when no card key or `os.codeaeffchen.de` card link is given, asking the user which project it belongs to unless the URL names the project, starts the user's CAOS timer on the card once it is created or read, then moves it to the `in_progress` column and adds the user to its assignees (keeping existing ones), branches off `origin/main` as `feature/<KEY>_<slug>` (or `fix/` for bug cards), implements the change and loops on user feedback until approved. Then commits via `commit-message`, pushes, opens a PR to `staging` via `promote-pr` (each with a manual fallback) and merges it automatically when there are no conflicts and no failing checks (which deploys staging), then opens the PR to `main` and leaves it open: the user merges it by hand or explicitly tells Claude to (which deploys production). Stops the timer and moves the card to the `testing` column after the staging merge. Without a `staging` branch only the `main` PR is opened. Columns are picked by type, never by name; never force-pushes or bypasses branch protection.

### Subagents

1. **code-review**: Expert PHP web application code reviewer with automatic framework detection. Reads `composer.json` to detect Laravel (`laravel/framework`) or Shopware 6 (`shopware/core`) and delegates framework-specific reviews to specialist subagents. Reviews for:
   - Code quality and best practices (PSR-1/PSR-12, SOLID, type safety)
   - Security vulnerabilities (SQL injection, XSS, CSRF)
   - Performance optimization (N+1 queries, caching)
   - General PHP patterns and conventions
   - Delegates framework-specific checks to code-review-laravel or code-review-shopware subagent
   - Delegates security scans to security-scanner subagent

2. **security-scanner**: Expert PHP web application security scanner with automatic framework detection. Specializes in OWASP Top 10, SQL injection, XSS, CSRF, authentication flaws, and insecure configurations. Reads `composer.json` to detect Laravel or Shopware 6 and delegates framework-specific security checks to specialist subagents. Performs comprehensive security audits with actionable remediation guidance.

3. **code-review-laravel**: Laravel specialist code reviewer (leaf agent). Delegated to by code-review when `laravel/framework` is detected. Reviews Eloquent/DB patterns (N+1, eager loading), controllers (thin controllers, Form Requests), Blade templates (XSS, CSRF, Livewire syntax), service providers, events/listeners, queue jobs, middleware, and config/cache compatibility.

4. **code-review-shopware**: Shopware 6 specialist code reviewer (leaf agent). Delegated to by code-review when `shopware/core` is detected. Reviews plugin architecture (lifecycle, services.xml), DAL usage (EntityDefinition, Criteria, Repository), Twig templates (sw_extends, |trans), event subscribers, migration patterns, and Shopware anti-patterns.

5. **security-scanner-laravel**: Laravel security specialist (leaf agent). Delegated to by security-scanner when `laravel/framework` is detected. Scans for mass assignment, Eloquent injection, Blade XSS/CSRF, route protection, Sanctum/Passport token security, signed URLs, broadcasting authorization, and Laravel configuration security.

6. **security-scanner-shopware**: Shopware 6 security specialist (leaf agent). Delegated to by security-scanner when `shopware/core` is detected. Scans for ACL/permissions, Store API security, Admin API authentication, plugin sandbox risks, Twig |raw abuse, DAL access control, and Shopware misconfigurations.

### Hooks

1. **hooks.json**: Hook configuration file registering PreToolUse hooks for the plugin.

2. **protect-secrets.js**: PreToolUse security hook that blocks access to secret/credential files using a configurable denylist. Covers `.env`, `.env.*`, SSH keys (`id_rsa*`, `id_ed25519*`), certificates (`*.pem`, `*.key`, `*.p12`, `*.pfx`, `*.crt`), keystores (`*.jks`, `*.keystore`), auth configs (`.npmrc`, `.netrc`, `.htpasswd`, `.pgpass`), vault files (`vault.yml`, `secrets.yml`, `secrets.json`), and more. Features:
   - 3-tier configuration: plugin defaults → `~/.claude/security/denylist.json` → `.claude/security/denylist.json`
   - Allow list for safe files (`.env.example`, `.env.dist`, `.env.template`)
   - Session-scoped overrides via `bin/exempt-secret` (temporary, lost on reboot)
   - Tiers are merged on every call, never cached, so edits apply at once and projects can't affect each other
   - Fail-closed design: blocks file access if the default denylist or the hook input can't be read
   - Intercepts Read, Edit, Write, Bash, Grep, and Glob tool calls
   - Bash commands go through `hooks/lib/shell.js`, a best-effort shell parser: checks every argument, redirection, substitution and nested `bash -c`, but not text such as commit messages or search patterns

3. **protect-credentials.js**: PreToolUse security hook that scans what a `git commit` would contain: staged changes, plus what `git commit -am`, `git commit <path>` or a preceding `git add` in the same command picks up. Patterns live in `hooks/lib/credential-scanner.js`. Detects AWS keys, API tokens, private keys, passwords, database connection strings, JWT tokens, GitHub/GitLab tokens, Slack/Discord webhooks, Stripe/SendGrid/Twilio keys, and other secret patterns. Blocks commits with clear error messages listing findings. Skips test files and placeholder values to reduce false positives. Fails open on errors.

4. **protect-1password.js**: PreToolUse hook that blocks 1Password CLI (`op`) commands which could expose secrets. Allows metadata reads (titles, vault/item names, URLs, usernames, tags) but blocks passwords, private keys, tokens, recovery codes, and documents. Features:
    - Allowlist of safe subcommands: `whoami`, `signin`, `signout`, `vault list/get`, `user list/get`, `account list/get`, `group list/get`, `item list/template`
    - `op item get` requires `--fields` restricted to a known-safe set (title, name, url, website, username, email, tags, category, vault, id, uuid, createdAt, updatedAt, favorite, trashed, version)
    - `op read "op://vault/item/field"` only allowed when the referenced field is in the safe set
    - Always blocks: `op document`, `op inject`, `op run`, `op connect`, `op events-api`, `op service-account`
    - `--reveal` flag is blocked on `op item get`
    - Scans command substitutions (`$(...)` and backticks) so `op` nested in substitutions is still caught
    - Fail-closed: unknown subcommands and unknown fields are blocked by default

5. **large-file-blocker.js**: PreToolUse hook that blocks creation of source files exceeding 800 lines. Documentation, data and lock files are exempt; `CLAUDE_MAX_FILE_LINES` changes the limit, `0` turns it off.


## Plugin: mtg-assistant

**Location:** `./mtg-assistant`
**Version:** see `.claude-plugin/plugin.json`

Magic: The Gathering assistant. Scope is MTG in general; the first skill manages Archidekt decks.

### Skills

1. **archidekt**: Reads and changes the user's Archidekt decks through the `archidekt` CLI (separate project `archidekt-cli`, which wraps Archidekt's undocumented web API). Gets the full card list (private decks included), adds and removes cards, changes quantities and swaps printings, singly or as one all-or-nothing batch (`apply`). Preflights the CLI and its login, asks before changes Claude proposed itself, removals the user didn't name and batches over five changes, and never runs `archidekt login` or touches the CLI's credentials.

### Hooks

1. **protect-archidekt-auth.js**: PreToolUse hook that keeps the Archidekt login out of the session. Blocks Read/Edit/Write/Grep/Glob and Bash access to `~/.config/archidekt/` and any `archidekt/credentials.json`, running `archidekt login` (the user logs in in their own terminal), and direct calls to `archidekt.com/api/rest-auth/`. Best effort, fails open on malformed input.

## Project Conventions

When working with this codebase:

### Code Review Standards
- Framework best practices should be followed
- Security is a top priority (use security-scanner subagent for OWASP Top 10 checks)

### Commit Messages
- Subject lines should be <=50 characters
- Use imperative mood ("Add feature" not "Added feature")
- Include detailed body explaining WHY, not just WHAT
- Reference issues/tickets when applicable

## Development Workflow

1. **Implementation**: Follow established framework conventions and project patterns
2. **Self-review**: Use quality-check skill on the unstaged diff to screen for design pattern fit, readability, SOLID/DRY violations, common performance anti-patterns, and dead code
3. **Testing**: Use test-generator skill to create comprehensive tests
4. **Review**: Use code-review subagent to check quality (delegates to security-scanner)
5. **Commit**: Use commit-message skill for professional commit messages

## Repository Information

- **Owner**: Tobias Kokesch (Binary Hype)
- **Email**: hallo@binary-hype.com
- **Repository**: https://github.com/Binary-Hype/claude-marketplace
- **License**: GPL-3.0

## Keywords

- Skills
- Git (commits)
- Web Development (PHP, JavaScript)
- Code Quality
- Testing
- Refactoring
- API Design Patterns
- Security (OWASP Top 10)
- Code Review Workflow (multi-framework: Laravel, Shopware 6, plain PHP)
- Shopware 6
- Database (MySQL, MariaDB, PostgreSQL)
- Dependency Auditing (CVEs, Licenses)
- Pull Request Review
- Merge Conflict Resolution
- Humanizer (AI Writing Detection, Text Editing)
- Code Visualization (Dependency Graph, Architecture Overview)
- Codeäffchen OS (CAOS) Card Workflow (Kanban, Branch, PR, Deploy)
- Magic: The Gathering (Archidekt Deck Management)

## Notes for AI Assistants

When working in this repository:

1. Each plugin is self-contained in its own directory
2. Skills are defined in `SKILL.md` files within each plugin. The description says what the skill does and contains a "Use when …" trigger; the body stays under 500 lines, with reference material in separate files
3. Hooks are defined in the `hooks/` directory with configuration in `hooks.json`
4. Plugin metadata is in `.claude-plugin/plugin.json`. It is the only place for the version: bump it with every change
5. Run `npx bats coding-assistant/tests mtg-assistant/tests` and `claude plugin validate --strict .` before committing; CI runs both
6. `CLAUDE.md` only imports this file. Edit `AGENTS.md`
7. All plugins are GPL-3.0 licensed and maintained by Binary Hype
