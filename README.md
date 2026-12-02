# Claude Code hand-off

A way to compact a Claude Code conversation that keeps the work, not the talk.

`/handoff` reads the last 5 to 10 exchanges of the conversation (what you asked, what Claude did and answered) and, where the project is in git, its last five commits. A model writes a short note from those, and the note is kept as a file in the place you chose for the project (see below). Then the conversation is cleared and a fresh one starts from the note: Claude reads it, says in two or three lines what it understands the task and the next step to be, and waits for your go-ahead.

The note opens with one sentence that tells the next agent what the task is:

```
TASK: Add the savings line to the cart; the line shows, tests are owed.

# Hand-off: Cart savings line

- Written: 2026-12-02 09:05, from the last 10 exchanges of the conversation
- Project folder: C:\Work
- Conversation: <id> (still resumable for the details)
- Git branch: feature-x

## Where the work stands
## Next step
## What the person wants
## Watch out
## Last 5 commits
## Not committed yet
## Files changed in these exchanges
```

This is an unofficial mod, not made or supported by Anthropic.

## Install

At the prompt of a Claude Code terminal session:

```
/plugin install hand-off --marketplace newlife70723/claude-code-hand-off
```

Answer `y` to add the marketplace, then choose a scope (the user scope makes it load in every session).

From a shell:

```
claude plugin install hand-off --marketplace newlife70723/claude-code-hand-off
```

## Use

- `/handoff` writes the note, clears the conversation and starts again from the note. The old conversation stays in the list, should you need it.
- `/handoff keep` writes the note and stays in this conversation.
- A HAND-OFF button above the prompt does the same as `/handoff`. Beside it, how full the context is; its color turns amber from half full and red above 80%.

```
╭────────────╮
│  HAND-OFF  │  context 63% full
╰────────────╯
```

## With the dashboard mod

The hand-off is one of a series with [claude-code-dashboard](https://github.com/newlife70723/claude-code-dashboard), a small dashboard of token usage and memory above the prompt. Each works alone. Where both are installed, they show as one: the dashboard draws the HAND-OFF tab on top of its token usage panel, and this mod leaves its own button out while `/handoff` keeps working.

```
╭────────────╮
│  HAND-OFF  │
╭─ TOKEN USAGE · Opus 5.5 ──────╮
```

Each knows the other is there by its command (`/dashboard`, `/handoff`); neither holds the other's code.

## Where the notes go

The first hand-off in a project writes nothing yet: it asks, above the prompt, where that project's notes should be kept.

```
╭─ HAND-OFF · where should the notes be kept? ────────────────────╮
│ Each hand-off keeps a short note of the work in hand,           │
│ so a fresh conversation can pick it up. Asked once per project. │
│                                                                 │
│ ( Add folder here ) ( Choose folder ) ( Type a path ) ( Not now )│
╰─────────────────────────────────────────────────────────────────╯
```

- **Add folder here:** a `hand-off` folder is made in the project.
- **Choose folder:** the system's own folder window opens (Windows, macOS).
- **Type a path:** a full path, or a folder inside the project.
- **Not now:** nothing is written.

The answer is kept per project in `~/.claude/hand-off-places.json`, and the hand-off then goes on. A session nobody can be asked in (`claude -p`) uses the project's `hand-off` folder.

## What it costs

Each note is one call to Sonnet, reading the last exchanges (at most about 36,000 characters) and the git log. Nothing is sent while the button just sits there.

## What it needs

- Claude Code with mods (function-hooks plugins), in a terminal.
- git, for the commits part; outside a git repository the note is written without it.
