# Claude Code hand-off

A way to compact a Claude Code conversation that keeps the work, not the talk.

`/handoff` reads the last 5 to 10 exchanges of the conversation (what you asked, what Claude did and answered) and, where the work is in git, the last commits of each repository it changed files in (the project's own first). A model writes a short note from those, and the note is kept as a file in the place you chose for the project (see below). Then the conversation is cleared and a fresh one starts from the note: Claude reads it, says in two or three lines what it understands the task and the next step to be, and waits for your go-ahead.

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

When the exchanges changed files in more than one repository (say a frontend and a backend), the note lists them under `- Git repos:` and gives each its own commits and not-committed sections. A repository that was only read is not named.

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
- `/handoff setup` opens the settings (below).
- `/handoff setup <folder>` opens the settings of that folder (a project other than this session's; quote a path with spaces), showing what is kept for it (its slashes either way) or the defaults where nothing is. The [dispatch](https://github.com/newlife70723/claude-code-dispatch) mod uses it to set up a task's repo before its executor hands off.
- A HAND-OFF tab above the prompt: its word does the same as `/handoff`, its `≡` opens the settings. Beside it, how full the context is; its color turns amber from half full and red above 80%.

```
╭──────────────╮
│ ≡ HAND-OFF   │  context 63% full
╰──────────────╯
```

The first hand-off asked for in each conversation shows the settings first (with what is kept for the project); Save, then press HAND-OFF again. Save only saves: it never starts a hand-off.

## With the dashboard mod

The hand-off is one of a series with [claude-code-dashboard](https://github.com/newlife70723/claude-code-dashboard), a small dashboard of token usage and memory above the prompt. Each works alone. Where both are installed, they show as one: the dashboard draws a HAND-OFF box first in its row, before the token usage panel, with `► RUN` (the same as `/handoff`) over `≡ SETTING` (the settings), and this mod leaves its own button out while `/handoff` keeps working.

```
╭─ HAND-OFF ─╮ ╭─ TOKEN USAGE · Opus 5.5 ──────────────────╮
│ ► RUN      │ │ ██ 44%       ██ 16%       ██ 91%   $94.38 │
│ ≡ SETTING  │ │ ██ context   ██ 5 hours   ██ 7 days cost  │
╰────────────╯ ╰───────────────────────────────────────────╯
```

Each knows the other is there by its command (`/dashboard`, `/handoff`); neither holds the other's code.

## Settings

Kept per project in `~/.claude/hand-off-places.json`. The first hand-off in a project writes nothing until they are saved. Four pages, one choice per row:

```
 Place   Conversation   Commits   Auto

 the last exchanges each note is written from
 ( ) None: from the git commits alone
 ( ) The last 5
 (●) The last 10
 ( ) The last 20
 ( ) All of the conversation (a longer, costlier note)

 Save   Cancel
```

- **Place:** a `hand-off` folder in the project, a folder chosen in the system's folder window (Windows, macOS), or a typed path.
- **Conversation:** how many of the last exchanges the note is written from: None, 5, 10, 20 or All.
- **Commits:** how many of the last git commits it names, with what is not committed: None, 3, 5 or 10. Conversation and Commits cannot both be None.
- **Auto:** hand off by itself, at the end of a reply, once the context is 50, 60, 70 or 80% full, or at a percent you type (**A percent I type**, then the number in the box under it: a whole number from 10 to 95; Save refuses anything else, says so, and keeps nothing until it is fixed or another choice is picked); Off by default. A typed percent shows as the choice, with its number, when the setup opens again. (Under 10% a fresh conversation can be that full as it starts; over 95% the conversation may be compacted or out of room before a reply ends there.) Only the main conversation's own replies count (a subagent finishing its turn does not), it never starts in the middle of a turn, and it hands off once per crossing: after that it waits until a reply ends under the fill again (the fresh conversation's first reply does) before it can hand off again. It writes the note as `/handoff` does, without showing the settings first. In a session nobody is in (`claude -p`, automatic work) the fresh conversation goes on with the work; otherwise it says what it understood and waits.

While the settings are open they hold the prompt bar, as a dialog would: the arrows move (Up and Down between rows, Left and Right along one), Enter chooses, typing fills the path box (or the percent box, digits only), and nothing is sent until Save or Cancel. A session nobody can be asked in uses the project's `hand-off` folder and the defaults.

Where an SDD file under `docs/sdd` was read or changed in the exchanges, the note names it (it does not copy it) and says which of its items was in progress.

## What it costs

Each note is one call to Sonnet, reading the last exchanges (at most about 36,000 characters; about 150,000 for All) and the git log. Nothing is sent while the button just sits there.

## What it needs

- Claude Code with mods (function-hooks plugins), in a terminal.
- git, for the commits part; files outside any git repository are left out of it.
