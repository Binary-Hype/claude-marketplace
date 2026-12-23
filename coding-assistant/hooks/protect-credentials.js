#!/usr/bin/env node
/**
 * PreToolUse hook: scans what a `git commit` would contain for credentials.
 *
 * Covers staged changes and also what the same command line is about to add:
 * `git commit -am`, `git commit <path>` and `git add x && git commit`.
 * Follows `cd <dir>` and `git -C <dir>`.
 *
 * Exit codes: 0 = allow, 2 = block (stderr is shown to Claude).
 * Fails open: a commit is never blocked because the scan itself broke.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { readStdinJSON, warn } = require('./lib/utils');
const { gitSubcommand, listCommands } = require('./lib/shell');
const { addedLines, scan } = require('./lib/credential-scanner');

const MAX_UNTRACKED_SIZE = 1024 * 1024;
const VALUE_OPTIONS = new Set([
  '-m', '--message', '-F', '--file', '-C', '-c', '-t', '--template', '--author', '--date',
  '--fixup', '--squash', '--reuse-message', '--reedit-message', '--trailer', '--cleanup',
]);

function parseCommitArgs(args) {
  let all = false;
  const paths = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--') return { all, paths: [...paths, ...args.slice(i + 1)] };
    if (VALUE_OPTIONS.has(arg)) i++;
    else if (arg === '--all') all = true;
    else if (/^-[a-zA-Z]/.test(arg)) {
      for (const flag of arg.slice(1)) {
        if (flag === 'a') all = true;
        if ('mFCct'.includes(flag)) {
          if (arg.endsWith(flag)) i++; // -am "message"
          break;
        }
        if ('Su'.includes(flag)) break; // optional value attached to the flag
      }
    } else if (!arg.startsWith('-')) paths.push(arg);
  }
  return { all, paths };
}

/**
 * The commits in a command line, each with the working-tree changes the same
 * line picks up before it. An empty pathspec list means the whole tree.
 */
function findCommits(command, cwd) {
  const commits = [];
  const added = [];
  let base = cwd;
  for (const { cmd, args } of listCommands(command)) {
    if (cmd === 'cd' && args.length) {
      base = path.resolve(base, args[args.length - 1].replace(/^~(?=\/|$)/, os.homedir()));
    }
    if (cmd !== 'git') continue;
    const { sub, rest, dir: gitDir } = gitSubcommand(args);
    const dir = gitDir ? path.resolve(base, gitDir) : base;
    if (sub === 'add' || sub === 'stage') {
      added.push({ dir, paths: rest.filter((a) => !a.startsWith('-')), untracked: true });
    } else if (sub === 'commit') {
      const { all, paths } = parseCommitArgs(rest);
      const workingTree = [...added];
      if (all) workingTree.push({ dir, paths: [], untracked: false });
      else if (paths.length) workingTree.push({ dir, paths, untracked: false });
      commits.push({ dir, workingTree });
    }
  }
  return commits;
}

function git(dir, args) {
  try {
    return execFileSync('git', ['-C', dir, '-c', 'core.quotePath=false', ...args], {
      encoding: 'utf8',
      maxBuffer: 256 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
  } catch {
    return '';
  }
}

const DIFF = ['diff', '--no-color', '--no-ext-diff', '-U0', '--src-prefix=a/', '--dst-prefix=b/'];

function untrackedLines(dir, paths) {
  return git(dir, ['ls-files', '-z', '--others', '--exclude-standard', '--', ...paths])
    .split('\0')
    .filter(Boolean)
    .flatMap((file) => {
      try {
        const full = path.join(dir, file);
        const stat = fs.lstatSync(full);
        if (!stat.isFile() || stat.size > MAX_UNTRACKED_SIZE) return [];
        const content = fs.readFileSync(full, 'utf8');
        return content.includes('\0') ? [] : content.split('\n').map((text) => ({ file, text }));
      } catch {
        return [];
      }
    });
}

function linesToCommit({ dir, workingTree }) {
  const lines = addedLines(git(dir, [...DIFF, '--cached']));
  for (const { dir: from, paths, untracked } of workingTree) {
    lines.push(...addedLines(git(from, [...DIFF, '--', ...paths])));
    if (untracked) lines.push(...untrackedLines(from, paths));
  }
  return lines;
}

async function main() {
  const input = await readStdinJSON();
  if (input.tool_name !== 'Bash') return;
  const command = (input.tool_input || {}).command || '';
  const findings = findCommits(command, input.cwd || process.cwd()).flatMap((c) => scan(linesToCommit(c)));
  if (!findings.length) return;

  const listed = findings.slice(0, 10).map((f) => `  - ${f.type} in ${f.file}: ${f.line_preview}`);
  if (findings.length > 10) listed.push(`  ... and ${findings.length - 10} more`);
  warn([
    'BLOCKED: Potential credentials detected in the changes to commit. Remove secrets before committing.',
    '',
    'Findings:',
    ...listed,
    '',
    'Use environment variables or a secret manager instead of hardcoding secrets.',
    'If these are false positives, tell the user and let them commit the flagged content.',
  ].join('\n'));
  process.exitCode = 2;
}

if (require.main === module) main().catch(() => {});

module.exports = { findCommits };
