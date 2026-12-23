/**
 * Small shell command parser for the security hooks.
 *
 * Best effort, not a full shell: it knows quoting, comments, redirections,
 * heredocs, command substitutions, separators and nested `bash -c "..."`.
 * Variables are not expanded, so `F=.en; cat ${F}v` is out of reach.
 */

const path = require('path');

const SHELLS = new Set(['bash', 'sh', 'zsh', 'dash', 'ksh', 'eval', 'ssh', 'ddev', 'docker', 'watch']);
const CODE_INTERPRETERS = new Set(['php', 'node', 'python', 'python3', 'ruby', 'perl', 'deno', 'bun']);
const KEYWORDS = new Set(['if', 'then', 'elif', 'else', 'while', 'until', 'do', '!', '{', '}']);
const WRAPPERS = new Set(['sudo', 'command', 'exec', 'time', 'nohup', 'env', 'builtin']);

// Commands that only name a file or show metadata, never its content.
const HARMLESS = new Set([
  'echo', 'printf', 'ls', 'test', '[', '[[', 'stat', 'touch', 'chmod', 'chown', 'mkdir', 'rm',
  'basename', 'dirname', 'realpath', 'readlink', 'cd', 'which',
]);
const HARMLESS_GIT = new Set(['check-ignore', 'rm', 'ls-files', 'status', 'commit']);
// The first plain argument of these is a pattern or script, not a file.
const SCRIPT_FIRST = new Set([
  'grep', 'egrep', 'fgrep', 'rg', 'ag', 'sed', 'gsed', 'awk', 'gawk', 'jq', 'yq',
]);
const COPY = new Set(['cp', 'mv', 'ln', 'install']);

const MAX_DEPTH = 5;

/** Index of the parenthesis that closes the one opened just before `start`. */
function closingParen(s, start) {
  let depth = 1;
  for (let i = start; i < s.length; i++) {
    const c = s[i];
    if (c === '\\') i++;
    else if (c === "'" || c === '"') {
      let j = i + 1;
      while (j < s.length && s[j] !== c) j += c === '"' && s[j] === '\\' ? 2 : 1;
      i = j;
    } else if (c === '(') depth++;
    else if (c === ')' && --depth === 0) return i;
  }
  return s.length;
}

/** Command substitutions inside text where quotes have no meaning. */
function substitutions(text) {
  const subs = [];
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '\\') i++;
    else if (text[i] === '$' && text[i + 1] === '(') {
      const end = closingParen(text, i + 2);
      subs.push(text.slice(i + 2, end));
      i = end;
    } else if (text[i] === '`') {
      let end = text.indexOf('`', i + 1);
      if (end === -1) end = text.length;
      subs.push(text.slice(i + 1, end));
      i = end;
    }
  }
  return subs;
}

/**
 * Split a command line into simple commands.
 * @returns {{tokens: string[], redirects: string[], subs: string[],
 *            heredocs: {body: string, quoted: boolean}[]}[]}
 */
function parse(s) {
  const segments = [];
  const newSegment = () => ({ tokens: [], redirects: [], subs: [], heredocs: [] });
  let seg = newSegment();
  let word = null;
  let wordQuoted = false;
  let target = 'token'; // what the current word becomes: token | redirect | heredoc
  let stripTabs = false;
  let pending = []; // heredocs whose body starts after the next newline

  const add = (text) => { word = (word === null ? '' : word) + text; };
  const endWord = () => {
    if (word === null) return;
    if (target === 'redirect') seg.redirects.push(word);
    else if (target === 'heredoc') pending.push({ seg, delimiter: word, quoted: wordQuoted, stripTabs });
    else seg.tokens.push(word);
    word = null;
    wordQuoted = false;
    target = 'token';
  };
  const endSegment = () => {
    endWord();
    segments.push(seg);
    seg = newSegment();
  };

  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (c === '\\') {
      if (s[i + 1] !== '\n' && i + 1 < s.length) { add(s[i + 1]); wordQuoted = true; }
      i += 2;
    } else if (c === "'") {
      let end = s.indexOf("'", i + 1);
      if (end === -1) end = s.length;
      add(s.slice(i + 1, end));
      wordQuoted = true;
      i = end + 1;
    } else if (c === '"') {
      let raw = '';
      i++;
      while (i < s.length && s[i] !== '"') {
        if (s[i] === '\\' && i + 1 < s.length) {
          raw += '"\\$`'.includes(s[i + 1]) ? s[i + 1] : s.slice(i, i + 2);
          i += 2;
        } else if (s[i] === '$' && s[i + 1] === '(') {
          const end = closingParen(s, i + 2);
          seg.subs.push(s.slice(i + 2, end));
          raw += ' ';
          i = end + 1;
        } else if (s[i] === '`') {
          let end = s.indexOf('`', i + 1);
          if (end === -1) end = s.length;
          seg.subs.push(s.slice(i + 1, end));
          raw += ' ';
          i = end + 1;
        } else raw += s[i++];
      }
      add(raw);
      wordQuoted = true;
      i++;
    } else if ((c === '$' || c === '<' || c === '>') && s[i + 1] === '(') {
      const end = closingParen(s, i + 2);
      seg.subs.push(s.slice(i + 2, end));
      add('');
      i = end + 1;
    } else if (c === '`') {
      let end = s.indexOf('`', i + 1);
      if (end === -1) end = s.length;
      seg.subs.push(s.slice(i + 1, end));
      add('');
      i = end + 1;
    } else if (c === '#' && word === null) {
      while (i < s.length && s[i] !== '\n') i++;
    } else if (s.startsWith('<<<', i)) {
      endWord();
      i += 3;
    } else if (s.startsWith('<<', i)) {
      endWord();
      i += 2;
      stripTabs = s[i] === '-';
      if (stripTabs) i++;
      target = 'heredoc';
    } else if (c === '<' || c === '>') {
      if (word !== null && /^\d+$/.test(word)) word = null; // file descriptor, as in 2>
      endWord();
      i++;
      while (i < s.length && '>&|'.includes(s[i])) i++;
      target = 'redirect';
    } else if (c === '\n') {
      endSegment();
      i++;
      for (const doc of pending) {
        const lines = [];
        while (i < s.length) {
          let end = s.indexOf('\n', i);
          if (end === -1) end = s.length;
          const line = s.slice(i, end);
          i = end + 1;
          if ((doc.stripTabs ? line.replace(/^\t+/, '') : line) === doc.delimiter) break;
          lines.push(line);
        }
        doc.seg.heredocs.push({ body: lines.join('\n'), quoted: doc.quoted });
      }
      pending = [];
    } else if (/\s/.test(c)) {
      endWord();
      i++;
    } else if (c === '&' && s[i + 1] === '>') {
      endWord();
      i++;
    } else if (';|&()'.includes(c)) {
      endSegment();
      i++;
    } else {
      add(c);
      i++;
    }
  }
  endSegment();
  return segments;
}

const name = (token) => path.basename(token || '');
const isAssignment = (token) => /^[A-Za-z_]\w*\+?=/.test(token);

/** Split a segment's tokens into leading assignments, command name and arguments. */
function splitCommand(tokens) {
  const assignments = [];
  let i = 0;
  let wrapped = false;
  for (; i < tokens.length; i++) {
    const token = tokens[i];
    if (isAssignment(token)) assignments.push(token);
    else if (WRAPPERS.has(name(token))) wrapped = true;
    else if (KEYWORDS.has(token) || (wrapped && token.startsWith('-'))) continue;
    else break;
  }
  return { assignments, cmd: name(tokens[i]), args: tokens.slice(i + 1) };
}

/** String literals in PHP/JS/Python/... code. */
function stringLiterals(code) {
  return [...code.matchAll(/(['"`])((?:\\.|(?!\1)[^\\])*)\1/gs)].map((m) => m[2]);
}

/**
 * Every simple command in a command line, nested ones included
 * (substitutions, `bash -c "..."`, heredocs fed to a shell).
 * @returns {{assignments: string[], cmd: string, args: string[], redirects: string[], code: string[]}[]}
 */
function listCommands(command, depth = 0) {
  if (depth > MAX_DEPTH) return [];
  const commands = [];
  const recurse = (text) => commands.push(...listCommands(text, depth + 1));

  for (const seg of parse(command)) {
    const { assignments, cmd, args } = splitCommand(seg.tokens);
    const entry = { assignments, cmd, args: [], redirects: seg.redirects, code: [] };
    commands.push(entry);
    seg.subs.forEach(recurse);

    let inShell = SHELLS.has(cmd);
    let inCode = CODE_INTERPRETERS.has(cmd);
    for (const arg of args) {
      if (inCode && /[\s;('"`]/.test(arg)) entry.code.push(arg);
      else if (inShell && /\s/.test(arg)) recurse(arg);
      else entry.args.push(arg);
      if (SHELLS.has(name(arg))) inShell = true;
      if (CODE_INTERPRETERS.has(name(arg))) inCode = true;
    }

    for (const doc of seg.heredocs) {
      if (inCode) entry.code.push(doc.body);
      else if (inShell) recurse(doc.body);
      else if (!doc.quoted) substitutions(doc.body).forEach(recurse);
    }
  }
  return commands;
}

/** Subcommand and its arguments, past git's global options. */
function gitSubcommand(args) {
  let dir = null;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '-C') dir = args[++i];
    else if (['-c', '--git-dir', '--work-tree', '--namespace'].includes(args[i])) i++;
    else if (!args[i].startsWith('-')) return { sub: args[i], rest: args.slice(i + 1), dir };
  }
  return { sub: '', rest: [], dir };
}

/** A token and the paths it may carry: `--file=x`, `HEAD:x`, `@x`. */
function pathsInToken(token) {
  if (/\s/.test(token)) return [token];
  return [token, ...token.split(/[=:,@]/)].filter(Boolean);
}

function pathsOfCommand({ cmd, args, code }, usesXargs) {
  const paths = code.flatMap(stringLiterals);

  if (!usesXargs) {
    if (HARMLESS.has(cmd)) return paths;
    if (cmd === 'find' && !args.some((a) => /^-(exec|ok|delete)/.test(a))) return paths;
    if (cmd === 'git' && HARMLESS_GIT.has(gitSubcommand(args).sub)) return paths;
  }

  let files = args;
  if (COPY.has(cmd) && !args.some((a) => /^(-t|--target-directory)/.test(a))) {
    // The destination is written, not read: `cp .env.example .env` is fine.
    const plain = args.filter((a) => !a.startsWith('-'));
    if (plain.length > 1) files = args.slice(0, args.lastIndexOf(plain[plain.length - 1]));
  } else if (SCRIPT_FIRST.has(cmd) && !args.some((a) => /^(-[ef].|--(regexp|file|expression)=)/.test(a))) {
    const script = args.findIndex((a) => !a.startsWith('-'));
    files = args.filter((_, i) => i !== script);
  }

  for (let i = 0; i < files.length; i++) {
    if (/^--(exclude|ignore)/.test(files[i])) {
      if (!files[i].includes('=')) i++;
      continue;
    }
    paths.push(...pathsInToken(files[i]));
  }
  return paths;
}

/** File paths whose content a Bash command may read, or that it redirects to. */
function extractFilePaths(command) {
  const commands = listCommands(command);
  const usesXargs = commands.some((c) => c.cmd === 'xargs');
  return commands.flatMap((c) => [
    ...c.redirects,
    ...c.assignments.flatMap(pathsInToken),
    ...pathsOfCommand(c, usesXargs),
  ]);
}

module.exports = { extractFilePaths, gitSubcommand, listCommands };
