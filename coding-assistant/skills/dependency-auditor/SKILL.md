---
name: dependency-auditor
description: Audits Composer, npm, Yarn and pnpm dependencies for known vulnerabilities, outdated and abandoned packages, license problems and unused packages. Use when the user asks for a dependency or security audit of packages, mentions CVEs, npm audit or composer audit, or wants to know which packages to update or replace.
argument-hint: "[path or package manager]"
---

# Dependency Auditor

Find out which dependencies need action and in which order. This is a read-only audit: never run `update`, `install`, `audit fix` or `remove` unless the user asks for it afterwards.

## Step 1: Detect the setup

- **Package managers:** `composer.lock`, `package-lock.json`, `yarn.lock`, `pnpm-lock.yaml`. Check subfolders too (monorepos, Shopware plugins, themes), but skip `vendor/` and `node_modules/`.
- **Yarn version:** `yarn --version`. 1.x is Classic, 2 and later is Berry. The commands differ.
- **DDEV:** if `.ddev/config.yaml` exists, run everything in the container: `ddev composer …`, `ddev npm …`, `ddev yarn …`, `ddev exec pnpm …`.
- **Project license:** the `license` field in the manifests. It decides which licenses are a problem.

## Step 2: Collect the data

| | Vulnerabilities | Outdated | Licenses |
|---|---|---|---|
| Composer | `composer audit --format=json` | `composer outdated --direct --format=json` | `composer licenses --format=json` |
| npm | `npm audit --json` | `npm outdated --json` | from the lock file, see below |
| Yarn Classic | `yarn audit --json` | `yarn outdated --json` | `yarn licenses list --json` |
| Yarn Berry | `yarn npm audit --all --recursive --json` | no command: compare with `npm view <pkg> version` | from the installed `package.json` files |
| pnpm | `pnpm audit --json` | `pnpm outdated --format json` | `pnpm licenses list --json` |

**Exit codes:** most of these exit non-zero when they *find* something. That's a result, not a failure. It only failed if there is no usable output; then report the check as not done instead of as clean.

**npm licenses** are in `package-lock.json` (lockfile version 2 or 3):

```bash
node -e '
const { packages } = require("./package-lock.json");
const byLicense = {};
for (const [path, p] of Object.entries(packages)) {
  if (path) (byLicense[p.license || "UNKNOWN"] ??= []).push(path.replace(/^.*node_modules\//, ""));
}
console.log(JSON.stringify(byLicense, null, 1));'
```

**Abandoned packages:** `composer audit` lists them under `abandoned`, with a replacement if there is one. For npm, look for `deprecated` entries in `package-lock.json`. No release for two years is only a hint. Small, finished packages don't need releases, so check for open security issues or an archived repository before calling one abandoned.

**Unused packages:** use `composer-unused` or `knip`/`depcheck` if the project already has them. Otherwise search the source and config files for the package's namespace or import name. Many packages are used without an import: framework auto-discovery, plugins, CLI tools in scripts, PHP extensions, `@types/*`. Report these as "possibly unused", never as certain.

## Step 3: Judge the findings

Severity from the advisory isn't priority. For each vulnerability, check:

- Is it a runtime or only a dev dependency?
- Does the project use the affected feature?
- Is it direct or transitive? For transitive ones, find who pulls it in with `composer why <pkg>`, `npm ls <pkg>`, `yarn why <pkg>` or `pnpm why <pkg>`.
- Is the fixed version within the current constraint, or does it need a major upgrade?

| Priority | What |
|---|---|
| Now | Exploitable vulnerability in a runtime dependency |
| Soon | Other vulnerabilities; abandoned packages that handle security or payments; framework versions past end of life |
| Routine | Patch and minor updates within the constraint |
| Plan | Major upgrades; replacing other abandoned packages |

**Licenses** (point out the risk, this isn't legal advice):

| License | In a proprietary project |
|---|---|
| MIT, BSD, ISC, Apache-2.0 | Fine, keep the notices |
| LGPL, MPL-2.0 | Usually fine if the library itself isn't modified |
| GPL | Problem when the software is distributed to others, including handing it over to a client. Running it on your own server isn't distribution |
| AGPL, SSPL | Problem even for hosted services |
| None or unknown | No permission to use it. Clarify |

**Constraints:** flag `*`, `dev-master` and open ranges such as `>=1.0`. Exact pins in an application are fine as long as someone updates them.

## Step 4: Report

Start with the result in two or three sentences, then the findings in priority order:

```markdown
## Now
- **vendor/package** 1.2.3 → 1.2.5 (CVE-YYYY-NNNNN, high)
  Affects <feature>, used in `src/Foo.php:42`. Pulled in by vendor/parent.
  Fix: `composer update vendor/package`

## Soon / Routine / Plan
| Package | Installed | Target | Why | Command |

## Licenses
| Package | License | Problem |

## Not checked
What failed or was skipped, and why
```

Take CVE numbers and fixed versions only from the tool output or the advisory, never from memory. Leave out empty sections except "Not checked". For a clean result, say which checks ran.

## Large projects

For several package managers or a monorepo, give each one to its own subagent so the raw JSON stays out of this conversation. Tell it to follow `${CLAUDE_SKILL_DIR}/SKILL.md` for one path and return only the findings.
