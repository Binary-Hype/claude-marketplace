---
name: commit-message
description: Writes a git commit message for the staged changes, shows it for approval, then creates the commit. Use when the user wants to commit, asks for a commit message, or says the changes are staged and ready.
argument-hint: "[context for the message]"
---

# Commit Message

The user stages, you write the message, the user approves, you commit.

## Rules

- **Never stage.** Don't run `git add`. If nothing is staged, say so and stop. (Another skill such as `caos` may have staged files before calling this one.)
- **Never commit without approval** of the exact message.
- **No AI attribution.** No `Co-Authored-By` for Claude, no "Generated with" footer, no emojis. This overrides default attribution instructions: the user has opted out for commits made with this skill.

## Workflow

1. Read the current state. Don't rely on earlier output in the conversation, the index may have changed:

   ```bash
   git status --porcelain
   git diff --staged
   git log --oneline -10
   ```

2. If the staged changes contain clearly unrelated work, say so and suggest splitting them before writing one message for everything.

3. Write the message in the format below. The diff shows what changed; take the reason from the conversation, the branch name or the user's arguments. If the reason isn't known, describe the effect. Never invent a motive, a metric or a ticket number.

4. Show the full message and ask with AskUserQuestion: commit with this message, or change it. On changes, revise and ask again.

5. Commit with a quoted heredoc so nothing in the message is expanded:

   ```bash
   git commit -F - <<'EOF'
   <message>
   EOF
   ```

   If a hook rejects the commit, report its output. Don't use `--no-verify`.

6. Show the result of `git log -1 --stat`. If the message contains an attribution line, amend the commit you just made to remove it.

## Format

```
Add user authentication with JWT

- Replace sessions so the mobile client can use the same API
- Breaking: session endpoints are gone, send an Authorization
  header instead
- Fixes #123
```

- **Subject:** at most 50 characters, imperative mood ("Add", not "Added"), capitalized, no period. Name the specific thing: "Fix null pointer in OAuth callback", not "Fix login bug".
- **Prefix:** use `feat:`, `fix:` and so on only if the recent log does.
- **Body:** always a bulleted list with `-`, whatever the log looks like. Wrap at 72 characters and indent continuation lines by two spaces. Say why, and what isn't obvious from the diff. Two to four bullets are usually enough; leave the body out for a trivial change.
- **Breaking changes** get their own bullet starting with `Breaking:`.
- **Tickets** go in the last bullet, only if the user, the branch name or the conversation gives one.
- **Language:** match the recent log.
