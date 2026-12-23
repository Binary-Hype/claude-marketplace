---
name: merge-conflict-resolver
description: Analyzes git conflicts from a merge, rebase, cherry-pick, revert or stash, recommends a resolution per conflict with a risk level, and applies the ones the user approves. Use when git reports conflicts, files contain conflict markers, a PR can't be merged because of conflicts, or the user asks how to resolve one.
argument-hint: "[file]"
---

# Merge Conflict Resolver

Work out what each side wanted, recommend a resolution for every conflict, and apply it once the user agrees.

## Step 1: Find out which operation is running

```bash
git status
git diff --name-only --diff-filter=U
for ref in MERGE_HEAD REBASE_HEAD CHERRY_PICK_HEAD REVERT_HEAD; do
  git rev-parse -q --verify "$ref" >/dev/null && echo "$ref"
done
```

This decides what the two sides mean. **In a rebase they are swapped** compared to a merge:

| Operation | "ours" (`HEAD`, upper block, stage 2) | "theirs" (lower block, stage 3) |
|---|---|---|
| merge | the current branch | the branch being merged in |
| rebase | the branch you rebase **onto**, plus commits already replayed | **the user's own commit** being replayed (`REBASE_HEAD`) |
| cherry-pick | the current branch | the picked commit |
| revert | the current branch | the state before the reverted commit |
| stash pop | the current branch | the stashed changes |

Never write a bare "ours" or "theirs" to the user. Name the branch or commit: "keep `main`'s version", "keep your commit `a1b2c3d`".

If there are no unmerged files, say so. When a PR has conflicts but nothing is in progress locally, offer to merge the target branch into the feature branch to reproduce them. Don't start that without asking.

## Step 2: Understand both sides

For each file, compare both sides with the common ancestor, not just with each other. The base shows who changed what:

```bash
git show :1:<file>    # base (missing if both sides added the file)
git show :2:<file>    # ours
git show :3:<file>    # theirs
git log --merge --oneline --left-right -- <file>    # commits behind the conflict (merge)
git show REBASE_HEAD -- <file>                      # the commit being replayed (rebase)
```

Read the code around the conflict as well. Check whether something outside the markers depends on either version: a renamed method, a changed signature, a moved file.

## Step 3: Pick a strategy per file type

| File | Strategy |
|---|---|
| Lock files | Resolve the manifest (`composer.json`, `package.json`) first. Then take the target branch's lock file and let the package manager add the missing changes (`composer update <changed packages>`, `npm install`). Don't delete the lock file: that upgrades everything |
| Migrations | Keep both. Rename one only if the order matters and it hasn't run on a shared environment |
| Config, translations | Usually both sides added entries. Keep both and check for duplicate keys |
| Generated files, build output | Regenerate after the sources are resolved |
| Deleted on one side, changed on the other | Find out why it was deleted. If it moved, port the change to the new place |
| Binary files | Ask which version to keep |
| Source code | Combine the intent of both changes. If they contradict each other, ask |

## Step 4: Recommend

For each conflict:

```
### src/Services/NotificationService.php:45-62
- main: dispatches notifications through a queued job
- feature/notifications: adds an email channel
- Recommendation: combine, adding the email channel inside the queued job
- Risk: medium, both change dispatch()
```

followed by the resolved code. Finish with a table of file, conflicts, recommendation and risk.

- **Low:** the changes are independent, or the file is regenerated.
- **Medium:** both sides change the same logic but the intent of each is clear.
- **High:** the sides contradict each other, or the code handles money, permissions or data migration. Always ask about these one by one.

## Step 5: Apply after approval

Don't edit before the user agrees. They may approve everything, or everything except the high-risk conflicts.

1. Edit the files and remove the markers.
2. Check for leftovers with `git diff --check`, then run the affected tests or at least a syntax check.
3. Stage each resolved file by name.
4. Ask before you finish the operation (`git merge --continue`, `git rebase --continue`, …). A rebase can stop again at the next commit: start over at Step 1.

`git checkout --ours/--theirs <file>` replaces the whole file, including changes that merged cleanly. Use it only when that is the intent, and check the table in Step 1 for which side is which.

Never run `--abort`, `--skip` or `git reset --hard` without explicit approval. They throw away resolutions or commits.
