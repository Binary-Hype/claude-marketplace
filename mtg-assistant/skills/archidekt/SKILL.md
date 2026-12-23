---
name: archidekt
description: |
  Reads and changes the user's Magic: The Gathering decks on Archidekt through the archidekt CLI. Gets the full card list (private decks included), adds and removes cards, changes quantities, and swaps printings, singly or as one batch. Use when the user pastes an archidekt.com/decks link or a deck id, or asks to add, cut, swap, or reprint cards in an Archidekt deck, or to apply deckbuilding suggestions to it. The Archidekt login token never enters the session.
argument-hint: "Deck link or id, plus what to change"
allowed-tools:
  - Bash
  - Read
  - Write
  - AskUserQuestion
---

# Archidekt decks via the archidekt CLI

Archidekt has no official API or MCP server. The `archidekt` CLI (separate project,
`archidekt-cli`) wraps the calls the Archidekt website makes. It holds the user's login token
and never prints it, so Claude can manage decks without seeing the token.

## Token rules (never break these)

- Never run `archidekt login`, never ask for the Archidekt password, never type it anywhere.
  The user logs in in **their own terminal**, not with `!` in this session (that output lands in
  the conversation).
- Never read, list, copy or search the CLI's config folder (`~/.config/archidekt/`) or its
  `credentials.json`. Never call Archidekt's `/api/rest-auth/` endpoints yourself, and never
  build requests with an `Authorization` header. The plugin's hook blocks these; do not try
  to get around it.
- Use only the CLI for anything that needs login. Public card search may also be fetched
  directly, but the CLI's `search` and `printings` are simpler.

## Step 1: Preflight

```bash
command -v archidekt >/dev/null || echo MISSING
archidekt whoami --json
```

- `MISSING`: tell the user to install the CLI (`npm install -g .` in their `archidekt-cli`
  checkout) and stop.
- Exit code 3 / `"loggedIn": false`: public decks still work for `list`. For a private deck or
  any change, ask the user to run `archidekt login` in their own terminal and say when they're
  done. Then run `whoami` again.

## Step 2: Read the deck

Always read the current deck before you change it or talk about its contents:

```bash
archidekt list <deck> --json
```

`<deck>` is the id or the full URL. The result has `deck`, `categories`, `totals` and
`cards[]`. Each card has `relationId` (this entry in this deck), `cardId` (the printing),
`scryfallId`, `name`, `set`, `collectorNumber`, `quantity`, `categories`, `modifier`,
`inDeck`.

- `inDeck: false` entries are in a category that doesn't count (Maybeboard, Sideboard). Leave
  them out of card counts and deck analysis unless the user asks about them.
- For card text, rules and legality, use a Scryfall tool if one is available. The CLI output is
  the source for what is in the deck and for Archidekt ids.

## Step 3: Change the deck

| Goal | Command |
|---|---|
| Add a card | `archidekt add <deck> "<name>" [--set <code> --cn <number>] [--qty N] [--category <name>]` |
| Remove an entry | `archidekt remove <deck> <card>` |
| Remove some copies | `archidekt remove <deck> <card> --qty N` |
| Set a quantity | `archidekt set-qty <deck> <card> <n>` |
| Swap the printing | `archidekt set-printing <deck> <card> --set <code> --cn <number> [--foil \| --nonfoil]` |
| Find a printing | `archidekt printings "<name>" --json` (newest first, with prices) |
| Look up a card | `archidekt search "<name>" [--set <code>] --json` |
| Several changes at once | `archidekt apply <deck> <changes.json>` |

`<card>` is the card name or its `relationId`. When a name matches more than one entry (two
printings of Swamp), the CLI exits 4 and lists them. Pick by `relationId`, and ask the user
only if their request doesn't say which. Double-faced cards in the deck match by their front
face name; to look one up with `search`, use the full `Front // Back` name or just the front
name without `--set`.

A printing can also be chosen with `--card-id <archidekt id>` or `--scryfall-id <uuid>`.
`--foil` fails with exit 4 when that printing has no foil version. Without `--category`,
`add` files the card under its main type (Creature, Land, ...).

Add `--json` to every command you parse. Every write command takes `--dry-run`.

### Go easy on Archidekt

Archidekt's API is meant for its own website, not for scripts. The CLI throttles itself (about
one request per second, 30 per minute, shared across calls) and caches card lookups for a day,
so a command may pause for a moment. Help it:

- Read the deck once per task and work from that result; read it again only after writing.
- Put several changes into one `apply` instead of a loop of single commands.
- Look up printings once per card, not once per candidate printing.
- If the CLI reports that Archidekt is rate-limiting, stop and tell the user. Do not retry in a
  loop or try other ways around it.

### Batches

Use `apply` for more than one change. It resolves every line first and sends one request, or
nothing if any line fails. Only one operation per deck entry is allowed in a batch. Lines may
also use `cardId`, `scryfallId` and `foil: true`. Write the file to a temporary folder (`mktemp -d`), never into a
project:

```json
[
  { "op": "add", "name": "Sol Ring", "set": "cmm", "cn": "410", "qty": 1, "categories": ["Ramp"] },
  { "op": "remove", "card": "Swamp", "qty": 1 },
  { "op": "set-qty", "card": 3110114498, "qty": 3 },
  { "op": "set-printing", "card": "Swamp", "set": "trk", "cn": "322" }
]
```

### When to ask first

- **Just do it:** a change the user spelled out ("add Sol Ring", "cut Swamp to 10", "switch
  the Swamps to HOB #196").
- **Dry run, show the plan, ask:** changes you proposed yourself (upgrade suggestions, cuts to
  hit 100 cards), removals of cards the user didn't name, and any batch of more than five
  changes. Show the plan as a short before → after list, not the raw JSON.
- Before a batch, save `archidekt list <deck> --json` to the temp folder so you can undo it
  with a reverse `apply` if the user asks.

### Choosing a printing

When the user names a set, find the collector number with `archidekt printings`. When they
describe one instead ("cheapest", "newest", "the borderless one", "the one I own"), pick from
`printings --json` and say which you picked (set, number, price). If several fit equally,
ask.

## Step 4: Report

After a write, the CLI re-reads the deck and returns the entry as it is now. An `unchanged`
action means the deck already matched and nothing was sent. Tell the user what changed in one line per card (`+1 Sol Ring (CMM #410)`, `Swamp: TRK #322 → HOB #196`) and the
new deck size from `archidekt list` when cards were added or removed.

## Errors

| Exit code | Meaning | What to do |
|---|---|---|
| 1 | Usage error | Fix the command; check `archidekt <command> --help` |
| 2 | API or network error, or rate-limited | Reads: retry once. Writes: never resend blindly. The CLI reads the deck back: if the change landed anyway it exits 0 with a warning; otherwise `error.write.status` is `not_applied` (safe to send again), `partial` or `unknown` (check with `archidekt list` first). Rate-limited or blocked: stop and tell the user. Repeated errors may mean Archidekt changed its site |
| 3 | Not logged in, or session expired | Ask the user to run `archidekt login` in their own terminal |
| 4 | Not found or ambiguous; also a private deck of another user (Archidekt answers "not found") | Use the listed candidates; ask the user if the request doesn't decide it. For a deck, check the id |
