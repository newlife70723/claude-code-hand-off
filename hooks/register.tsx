import type { ElementTable, EngineInterface, Register, SessionMessage } from 'claude-code'

import type { SetupItem, SetupLine, SetupPost } from './setup-client'

// /handoff: a way to compact a conversation that keeps the work, not the talk.
//
// It picks the current work up from the last 5 to 10 exchanges of the
// conversation (what the person asked, what Claude did and answered) and,
// where the project is in git, from its last five commits; has a model write
// a short note from those; and keeps the note as a file in the project's
// hand-off folder. The note opens with one sentence that tells the next agent
// what the task is.
//
// Where the notes go is asked the first time in each project, above the
// prompt: a "hand-off" folder in the project, or a place the person types.
// The answer is kept in ~/.claude/hand-off-places.json. A session nobody can
// be asked in (claude -p) uses the project's folder.
//
// The setup's Auto page sets a context fill (50 to 80%, a whole number from 10
// to 95 the person types, or never) at which the
// hand-off starts by itself: at the end of a reply, never in the middle of
// work. In a session nobody is in, the fresh conversation then goes on with
// the work; otherwise it says what it understood and waits, as after a press.
//
//   /handoff        writes the note, then clears the conversation and starts
//                   again from the note (the old conversation stays resumable)
//   /handoff keep   writes the note and stays in this conversation
//   /handoff setup [folder]  opens the settings: this project's, or the named folder's
//
// A HAND-OFF button always shows in the band above the prompt, in a small
// frame drawn as the dashboard mod's panels are: pressing it is /handoff.
// Beside it, how full the context is.
//
// One of a series with the dashboard mod. Each works alone; where both are
// installed they show as one: the dashboard draws a HAND-OFF box (RUN,
// SETTING) first in its row and this mod leaves its own out. (The dashboard is known to be
// there by its /dashboard command being listed.)
//
// Only the last exchanges are read, never the whole conversation: that keeps
// the note about the work in hand, and the writing cheap.

/** The folder made in the project for the notes, where the person says yes. */
const FOLDER = 'hand-off'
const MIN_EXCHANGES = 5
const MAX_EXCHANGES = 10
const MAX_CHARS = 36_000
/** The room for a note read from the whole conversation, in characters. */
const ALL_CHARS = 150_000
/** The amounts the Reference page offers: commits (0 is none) and exchanges (-1 is none, 0 is all). */
const COMMIT_AMOUNTS = [0, 3, 5, 10] as const
const NO_EXCHANGES = -1
const EXCHANGE_AMOUNTS = [NO_EXCHANGES, 5, 10, 20, 0] as const
/** The context fills, in percent, at which a hand-off may start by itself; 0 is never. */
const AUTO_AMOUNTS = [0, 50, 60, 70, 80] as const
/**
 * The bounds of a fill the person types on the Auto page. Under 10% a fresh
 * conversation can already be that full when it starts (a note read and the
 * rules loaded); over 95% the conversation may be compacted or out of room
 * before a reply ends there.
 */
const AUTO_MIN = 10
const AUTO_MAX = 95
/** A fill the Auto page keeps: 0 (never) or a whole percent within the bounds. */
const isAutoFill = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && (n === 0 || (n >= AUTO_MIN && n <= AUTO_MAX))
/** From this fill of the context, in percent, the button's note says it is time. */
const TIME_FROM = 50

const CALM = '#7aa2f7'
/** The button's own fill inside its frame, and its label's color under the pointer (on the tint). */
const KEY_FILL = '#2b3345'
const KEY_INK = '#1b1f27'
const AMBER = '#e0af4f'
const RED = '#e5534b'

/** What a note refers to, chosen per project on the setup's Reference page. */
type Refs = {
  /** How many of the last exchanges are read; 0 is the whole conversation, -1 none of it. */
  exchanges: number
  /** How many of the last commits are named; 0 is none (nor what is not committed). */
  commits: number
  pending: boolean
  files: boolean
  /** The SDD files the exchanges read or changed, named (not copied) in the note. */
  sdd: boolean
  /** Where the project keeps its SDD files, inside the project. */
  sddFolder: string
  /** The context fill, in percent, at which a hand-off starts by itself at the end of a reply; 0 is never. */
  auto: number
}
/** A project's hand-off settings: where its notes go, and what they refer to. */
type Settings = { folder: string } & Refs

const DEFAULT_REFS: Refs = { exchanges: 10, commits: 5, pending: true, files: true, sdd: true, sddFolder: 'docs/sdd', auto: 0 }

type Place = 'here' | 'chosen' | 'typed'
type Page = 'place' | 'conversation' | 'commits' | 'auto'

/** The id of the dialog pane the setup opens in. */
const SETUP_PANE = 'hand-off-setup'

/** The setup panel, while it is open. */
const setup = {
  isOpen: false,
  /** True where it opened as a dialog pane (which holds the keyboard); else it is drawn in the band. */
  inPane: false,
  /** Set where the panel was opened by a hand-off: it goes on once saved. */
  then: undefined as { isKept: boolean } | undefined,
  /** The project the panel is about, as it was when opened. */
  cwd: '',
  page: 'place' as Page,
  place: 'here' as Place,
  chosen: '',
  typed: '',
  /** True while the system's folder window is open. */
  isPicking: false,
  problem: '',
  refs: { ...DEFAULT_REFS },
  /** True where the Auto fill is one the person types, not one of the offered ones. */
  autoOwn: false,
  /** The Auto fill as typed (digits only), until Save checks it. */
  autoTyped: '',
  /** The highlight: which row of controls, and which control in it. */
  cursor: { stop: 0, col: 0 },
  /** While the setup is open it holds the prompt bar: what the person had typed there, put back at the close. */
  draft: undefined as { text: string; cursor: number } | undefined,
}

/**
 * What the prompt bar holds while the setup has it: three lines, the caret on
 * the middle one (so every arrow is a move there). The middle one holds a blank
 * braille cell: it draws as nothing, yet the bar is not empty, so Enter submits
 * (an empty or all-space bar sends nothing, and the setup would not hear it).
 */
const HOLD_TEXT = '\n\u2800\n\u2800'
const HOLD_CURSOR = 1

/** Takes the prompt bar for the setup: every key pressed there goes to the setup, and nothing is sent. */
async function holdPrompt($: EngineInterface): Promise<void> {
  if (setup.draft === undefined) {
    const box = await $.prompt.read().catch(() => ({ text: '', cursor: 0 }))
    setup.draft = { text: box.text === HOLD_TEXT ? '' : box.text, cursor: box.cursor }
  }
  await $.prompt.fill({ text: HOLD_TEXT, cursor: HOLD_CURSOR }).catch(() => undefined)
}

/** Gives the prompt bar back, with what the person had typed in it. */
async function releasePrompt($: EngineInterface): Promise<void> {
  const draft = setup.draft
  setup.draft = undefined
  if (draft === undefined) return
  await $.prompt.fill({ text: draft.text, cursor: draft.cursor }).catch(() => undefined)
}

/** The rows the setup last drew: what its keys move over. */
let setupLines: SetupLine[] = []

/**
 * One key for the setup, from the prompt bar or from its own drawing: Up and
 * Down move between rows, Left and Right along one, Enter presses; in the path
 * box, characters type and Backspace erases.
 */
function setupKey($: EngineInterface, key: string, typed = ''): void {
  const stops = setupLines.flatMap((line, at) => (line.kind === 'text' ? [] : [at]))
  if (stops.length === 0) return
  const stop = Math.min(setup.cursor.stop, stops.length - 1)
  const line = setupLines[stops[stop] ?? -1]
  const count = line?.kind === 'items' ? line.items.length : 1
  const col = Math.min(setup.cursor.col, count - 1)
  const moveTo = (next: { stop: number; col: number }): void => {
    setup.cursor = next
    $.ui.invalidate('ui.render')
  }
  if (key === 'up') return moveTo({ stop: Math.max(0, stop - 1), col })
  if (key === 'down' || key === 'tab') return moveTo({ stop: Math.min(stops.length - 1, stop + 1), col })
  if (line?.kind === 'items') {
    if (key === 'left') return moveTo({ stop, col: Math.max(0, col - 1) })
    if (key === 'right') return moveTo({ stop, col: Math.min(count - 1, col + 1) })
    if (key === 'return' || key === ' ') {
      const item = line.items[col]
      if (item !== undefined) setupActions.get(item.id)?.()
    }

    return
  }
  if (line?.kind === 'input' && line.id === 'auto-input') {
    // A percent: digits only, three at most (so 100 is seen, and refused at Save).
    const more = typed !== '' && !typed.includes('\n') ? typed : key.length === 1 ? key : ''
    if (key === 'backspace') setup.autoTyped = setup.autoTyped.slice(0, -1)
    else if (key === 'return') setup.problem = ''
    else setup.autoTyped = `${setup.autoTyped}${more.replace(/\D/g, '')}`.slice(0, 3)
    $.ui.invalidate('ui.render')

    return
  }
  if (line?.kind === 'input') {
    if (key === 'backspace') setup.typed = [...setup.typed].slice(0, -1).join('')
    else if (key === 'return') setup.problem = ''
    else if (typed !== '' && !typed.includes('\n')) setup.typed += typed
    else if (key.length === 1) setup.typed += key
    $.ui.invalidate('ui.render')
  }
}

const sepOf = (folder: string): string => (folder.includes('\\') ? '\\' : '/')
const keyOf = (folder: string): string => folder.replace(/[\\/]+$/, '').toLowerCase()
const hereOf = (cwd: string): string => `${cwd.replace(/[\\/]+$/, '')}${sepOf(cwd || '\\')}${FOLDER}`

async function placesFile($: EngineInterface): Promise<string | undefined> {
  const home = (await $.env.get('USERPROFILE')) ?? (await $.env.get('HOME'))

  return home === undefined ? undefined : `${home}${sepOf(home)}.claude${sepOf(home)}hand-off-places.json`
}

async function readPlaces($: EngineInterface): Promise<Record<string, unknown>> {
  const file = await placesFile($)
  if (file === undefined) return {}
  try {
    const parsed: unknown = JSON.parse(await $.fs.read(file))

    return parsed !== null && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

/**
 * The key a project has in the places file: the one already there for it,
 * whichever way its slashes go (a folder named by /handoff setup <folder> may
 * be written with either), else its own (lower case, no trailing slash).
 */
function placeKeyOf(places: Record<string, unknown>, cwd: string): string {
  const own = keyOf(cwd)
  if (own in places) return own
  const bare = (key: string): string => keyOf(key).replace(/\//g, '\\')

  return Object.keys(places).find(key => bare(key) === bare(cwd)) ?? own
}

/** This project's settings, or undefined where it was never set up. (An early entry was the folder alone.) */
async function settingsOf($: EngineInterface, cwd: string): Promise<Settings | undefined> {
  const places = await readPlaces($)
  const kept = places[placeKeyOf(places, cwd)]
  if (typeof kept === 'string') return kept === '' ? undefined : { folder: kept, ...DEFAULT_REFS }
  if (kept === null || typeof kept !== 'object') return undefined
  const one = kept as Partial<Settings>
  if (typeof one.folder !== 'string' || one.folder === '') return undefined

  return {
    folder: one.folder,
    exchanges: typeof one.exchanges === 'number' && (EXCHANGE_AMOUNTS as readonly number[]).includes(one.exchanges) ? one.exchanges : 10,
    // An early entry said yes or no to commits: yes was five.
    commits:
      typeof one.commits === 'number' && (COMMIT_AMOUNTS as readonly number[]).includes(one.commits)
        ? one.commits
        : (one.commits as unknown) === false
          ? 0
          : 5,
    pending: one.pending !== false,
    files: one.files !== false,
    sdd: one.sdd !== false,
    sddFolder: typeof one.sddFolder === 'string' && one.sddFolder.trim() !== '' ? one.sddFolder.trim() : DEFAULT_REFS.sddFolder,
    auto: isAutoFill(one.auto) ? one.auto : 0,
  }
}

async function keepSettings($: EngineInterface, cwd: string, settings: Settings): Promise<void> {
  const file = await placesFile($)
  if (file === undefined) return
  const places = await readPlaces($)
  places[placeKeyOf(places, cwd)] = settings
  await $.fs.write(file, `${JSON.stringify(places, null, 2)}\n`)
}

/**
 * Opens the setup panel with the project's settings as they are (or the
 * defaults). `folder`: the project to set up, where it is not this session's
 * (`/handoff setup <folder>`, as the dispatch mod asks for a task's repo).
 */
async function openSetup($: EngineInterface, then: { isKept: boolean } | undefined, folder?: string): Promise<void> {
  const cwd = folder ?? (await projectRoot($))
  const kept = await settingsOf($, cwd)
  setup.isOpen = true
  setup.then = then
  setup.cwd = cwd
  setup.page = 'place'
  setup.isPicking = false
  setup.problem = ''
  setup.chosen = ''
  setup.typed = ''
  setup.place = 'here'
  if (kept !== undefined && keyOf(kept.folder) !== keyOf(hereOf(cwd))) {
    setup.place = 'chosen'
    setup.chosen = kept.folder
  }
  const { folder: _folder, ...refs } = kept ?? { folder: '', ...DEFAULT_REFS }
  setup.refs = refs
  // A kept fill that is not one of the offered ones shows as the typed one, with its number.
  setup.autoOwn = !(AUTO_AMOUNTS as readonly number[]).includes(refs.auto)
  setup.autoTyped = setup.autoOwn ? String(refs.auto) : ''
  setup.inPane = false
  // Shown a moment later, once the command's own line has left the prompt box:
  // a dialog takes the keyboard only from an empty prompt.
  $.clock.after(150, () => void showSetup($).catch(() => undefined))
}

/**
 * The project the session belongs to: where it started (or where /cd took it),
 * not the folder its last shell command ran in, which moves. Read as the
 * session's directory where the root cannot be had.
 */
async function projectRoot($: EngineInterface): Promise<string> {
  return $.session.root().catch(() => $.session.cwd())
}

/** The band's site id, as its last drawing named it. */
let bandId = ''

/**
 * Opens the setup as a pane above the prompt, worked by the mouse alone: it
 * never takes the keyboard, so the keys stay with the prompt (Esc at an empty
 * prompt still closes it). Where no pane can be placed, it is drawn in the band.
 */
async function showSetup($: EngineInterface): Promise<void> {
  if (!setup.isOpen) return
  const opened = await $.ui
    .open({ id: SETUP_PANE, title: 'HAND-OFF · set up for this project', closeOnEscape: true, holdToasts: true, rows: 14, columns: 70 })
    .catch(() => undefined)
  setup.inPane = opened?.isPlaced === true
  setup.cursor = { stop: 0, col: 0 }
  await holdPrompt($)
  $.ui.invalidate('ui.render')
}

/**
 * Opens the system's own folder window, starting at `from`, and answers the
 * folder chosen: '' where the person closed it, undefined where none could be
 * opened (no Windows, no macOS). It waits for the person, up to ten minutes.
 */
async function pickFolder($: EngineInterface, from: string): Promise<string | undefined> {
  const isWindows = from.includes('\\') || /^[a-zA-Z]:/.test(from)
  const argv = isWindows
    ? [
        'powershell.exe',
        '-NoProfile',
        '-STA',
        '-Command',
        [
          'Add-Type -AssemblyName System.Windows.Forms',
          '$f = New-Object System.Windows.Forms.FolderBrowserDialog',
          "$f.Description = 'Where should hand-off notes be kept for this project?'",
          '$f.ShowNewFolderButton = $true',
          `$f.SelectedPath = '${from.replace(/'/g, "''")}'`,
          // An owner kept on top, so the window opens over the terminal.
          '$o = New-Object System.Windows.Forms.Form -Property @{ TopMost = $true; ShowInTaskbar = $false }',
          "if ($f.ShowDialog($o) -eq 'OK') { Write-Output $f.SelectedPath }",
        ].join('; '),
      ]
    : ['osascript', '-e', 'POSIX path of (choose folder with prompt "Where should hand-off notes be kept for this project?")']
  const ran = await $.process.run(argv, { timeoutMs: 600_000 }).catch(() => undefined)
  if (ran === undefined) return undefined
  // osascript ends with an error where the person cancels: that is a close, not a failure.
  if (ran.exitCode !== 0) return isWindows ? undefined : ''

  return ran.stdout.trim().replace(/[\\/]+$/, '')
}

/** The folder the person typed, made absolute against the project's. */
function folderFrom(typed: string, cwd: string): string {
  const bare = typed.trim().replace(/^["']+|["']+$/g, '').replace(/[\\/]+$/, '')
  if (bare === '') return ''
  const isAbsolute = /^[a-zA-Z]:[\\/]/.test(bare) || bare.startsWith('\\\\') || bare.startsWith('/')

  return isAbsolute ? bare : `${cwd.replace(/[\\/]+$/, '')}${sepOf(cwd)}${bare}`
}

let isInteractive = true
/**
 * True once the person has seen the settings in this conversation: the first
 * hand-off asked for in a conversation opens them (with what is kept), and the
 * next one runs. A fresh conversation, a /clear one included, starts unseen.
 */
let isSeenHere = false

const gauge = { percent: undefined as number | undefined, isAsked: false, isWriting: false, hasDashboard: false }


/** Looks whether the dashboard mod is there, and draws again where that changed. */
async function findDashboard($: EngineInterface): Promise<void> {
  const commands = await $.command.list().catch(() => [])
  const has = commands.some(one => one.name === 'dashboard' || one.name.endsWith(':dashboard'))
  if (has === gauge.hasDashboard) return
  gauge.hasDashboard = has
  $.ui.invalidate('ui.render')
}

/** One exchange: what the person asked, what Claude did, what it answered. */
type Exchange = { asked: string; did: string[]; files: string[]; seen: string[]; answered: string }
type Git = { branch: string; commits: string[]; pending: string[] }

function field(input: Record<string, unknown>, name: string): string {
  const value = input[name]

  return typeof value === 'string' ? value : ''
}

function oneLine(text: string, room: number): string {
  const flat = text.replace(/\s+/g, ' ').trim()

  return flat.length > room ? `${flat.slice(0, room - 1)}...` : flat
}

/** What the engine itself puts in a user row is no request of the person's. */
function isTyped(text: string): boolean {
  const trimmed = text.trim()

  return trimmed !== '' && !trimmed.startsWith('<') && !trimmed.startsWith('[SYSTEM')
}

/** The conversation as exchanges, oldest first. */
function exchangesOf(messages: readonly SessionMessage[]): Exchange[] {
  const all: Exchange[] = []
  let now: Exchange | undefined
  for (const message of messages) {
    if (message.role === 'user') {
      if (!isTyped(message.text)) continue
      now = { asked: message.text.trim(), did: [], files: [], seen: [], answered: '' }
      all.push(now)
      continue
    }
    if (now === undefined) continue
    if (message.text.trim() !== '') now.answered = `${now.answered}\n${message.text.trim()}`.trim()
    for (const use of message.toolUses) {
      const path = field(use.input, 'file_path') || field(use.input, 'notebook_path')
      const what = path || field(use.input, 'description') || field(use.input, 'command') || field(use.input, 'pattern')
      now.did.push(oneLine(`${use.tool}${what === '' ? '' : `: ${what}`}`, 160))
      if (path !== '' && (use.tool === 'Edit' || use.tool === 'Write' || use.tool === 'NotebookEdit') && !now.files.includes(path)) {
        now.files.push(path)
      }
      if (path !== '' && !now.seen.includes(path)) now.seen.push(path)
    }
  }

  return all
}

function textOf(one: Exchange, nth: number): string {
  return [
    `EXCHANGE ${nth}`,
    `The person asked: ${one.asked.slice(0, 1800)}`,
    one.did.length > 0 ? `Claude did:\n${one.did.slice(-25).map(line => `- ${line}`).join('\n')}` : 'Claude did: nothing but answer.',
    `Claude answered: ${one.answered.slice(-2600) || '(no text)'}`,
  ].join('\n')
}

/** The last exchanges: as many as the settings ask where they fit the room, never fewer than five. */
function recentOf(all: readonly Exchange[], most = MAX_EXCHANGES): Exchange[] {
  // 0 is the whole conversation, in a larger room; the oldest go first where it overflows.
  let recent = most === 0 ? [...all] : all.slice(-most)
  const room = most === 0 ? ALL_CHARS : MAX_CHARS
  const size = (list: readonly Exchange[]): number => list.reduce((sum, one, at) => sum + textOf(one, at + 1).length, 0)
  while (recent.length > MIN_EXCHANGES && size(recent) > room) recent = recent.slice(1)

  return recent
}

async function git($: EngineInterface, cwd: string, args: readonly string[]): Promise<string> {
  const ran = await $.process.run(['git', '-C', cwd, ...args], { timeoutMs: 15_000 }).catch(() => undefined)

  return ran !== undefined && ran.exitCode === 0 ? ran.stdout.trim() : ''
}

/** The branch, the last five commits and what is not committed; undefined outside git. */
async function gitOf($: EngineInterface, cwd: string, commits: number): Promise<Git | undefined> {
  if ((await git($, cwd, ['rev-parse', '--is-inside-work-tree'])) !== 'true') return undefined
  const log = commits === 0 ? '' : await git($, cwd, ['log', `-${commits}`, '--date=short', '--pretty=format:%h | %ad | %s'])
  const status = await git($, cwd, ['status', '--short'])

  return {
    branch: await git($, cwd, ['branch', '--show-current']),
    commits: log === '' ? [] : log.split(/\r?\n/),
    pending: status === '' ? [] : status.split(/\r?\n/).slice(0, 30),
  }
}

/** One git repo the note names: where it is, with its branch, commits and what is not committed. */
type Repo = Git & { root: string }
/** The most repos one note names, and the most folders looked up to find them. */
const MAX_REPOS = 5
const MAX_DIRS = 40

const dirOf = (path: string): string => {
  const cut = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'))

  return cut > 0 ? path.slice(0, cut) : path
}
const sameKey = (path: string): string => path.replace(/[\\/]+/g, '/').replace(/\/+$/, '').toLowerCase()

/** The repos the work is in: the project's own first, then each other one a changed file is in. */
async function reposOf($: EngineInterface, cwd: string, files: readonly string[], commits: number): Promise<Repo[]> {
  const repos: Repo[] = []
  const found = new Set<string>()
  const dirs = [...new Set([cwd, ...files.map(dirOf)])].slice(0, MAX_DIRS)
  for (const dir of dirs) {
    if (repos.length >= MAX_REPOS) break
    const top = await git($, dir, ['rev-parse', '--show-toplevel'])
    if (top === '' || found.has(sameKey(top))) continue
    found.add(sameKey(top))
    const one = await gitOf($, top, commits)
    // git answers with slashes; the note writes the folder the way the project's own path is written.
    if (one !== undefined) repos.push({ ...one, root: sepOf(cwd) === '\\' ? top.replace(/\//g, '\\') : top })
  }

  return repos
}

const SYSTEM =
  'You write hand-off notes: short notes that let another AI coding agent, who has seen nothing of the conversation, pick the work up at once. You write only what the material says.'

const RULES = [
  'Below are the last exchanges of a conversation between a person and an AI coding assistant, oldest first, and, where the work is in git, the last commits of each repo it touched. Write the hand-off note for the agent who continues this work in a new conversation.',
  'Answer in exactly this form, and nothing else:',
  '',
  'ABSTRACT: one sentence, at most 30 words, saying what the task is and where it stands. It is the first thing the next agent reads.',
  'TITLE: three to six words naming the work.',
  '---',
  '## Where the work stands',
  'What is done and working, what is half done, what was only talked about. Name files by their full paths.',
  '## Next step',
  'What the person asked for last and what is still owed to them: the first thing to do. If nothing is owed, say that the work waits for the person.',
  '## What the person wants',
  'Their decisions, preferences and corrections in these exchanges that the next agent must keep to. A short list.',
  '## Watch out',
  'What is not tested, what failed, what is known not to work. Leave the heading out if there is nothing.',
  '',
  'Where SDD files are named below, the plan is in them: do not repeat it; under "Where the work stands" say which of its items is in progress.',
  '',
  'Write plainly and briefly: the whole note under 400 words. The newest exchanges count most: where an older one was overtaken, say only how things are now. Never invent a file, a result or a decision.',
].join('\n')

type Written = { path: string; abstract: string } | { problem: string }

/** Writes the note, and answers where it is. */
async function writeNote($: EngineInterface, settings: Settings): Promise<Written> {
  const { folder } = settings
  const cwd = await projectRoot($)
  const all = exchangesOf(await $.session.messages())
  const isTalkRead = settings.exchanges !== NO_EXCHANGES
  if (!isTalkRead && settings.commits === 0) return { problem: 'The hand-off settings refer to nothing: choose a conversation or a git commit amount (/handoff setup).' }
  if (isTalkRead && all.length === 0) return { problem: 'There is nothing to hand off yet: this conversation has no exchange.' }
  const recent = isTalkRead ? recentOf(all, settings.exchanges) : []
  // The git part: the last commits and, with them, what is not committed yet, of the project's repo
  // and of every other repo a file changed in these exchanges is in.
  const usesGit = settings.commits > 0
  const changed = [...new Set((isTalkRead ? recent : all).flatMap(one => one.files))]
  const repos = usesGit ? await reposOf($, cwd, changed, settings.commits) : []
  const isMany = repos.length > 1
  const nameOf = (repo: Repo): string => (isMany ? `: ${repo.root} (branch ${repo.branch || 'detached'})` : '')
  // The SDD files these exchanges read or changed: those under the project's SDD folder.
  const sddMark = settings.sddFolder.replace(/[\\/]+/g, '/').replace(/^\/+|\/+$/g, '').toLowerCase()
  const sddFiles = settings.sdd
    ? [...new Set(recent.flatMap(one => one.seen))].filter(file => file.replace(/[\\/]+/g, '/').toLowerCase().includes(`${sddMark}/`))
    : []
  const material = [
    isTalkRead ? recent.map((one, at) => textOf(one, at + 1)).join('\n\n') : 'CONVERSATION: none is given. Write the note from the commits and what is not committed alone.',
    repos.length === 0
      ? usesGit
        ? 'GIT: the project is not in git.'
        : ''
      : repos
          .map(repo => `GIT${isMany ? ` ${repo.root}` : ''}: branch ${repo.branch || '(detached)'}\nLast commits, newest first:\n${repo.commits.join('\n') || '(none)'}`)
          .join('\n\n'),
    sddFiles.length > 0 ? `SDD FILES used in these exchanges:\n${sddFiles.join('\n')}` : '',
  ]
    .filter(part => part !== '')
    .join('\n\n')
  const reply = await $.model.complete({
    model: 'sonnet',
    system: SYSTEM,
    prompt: `${RULES}\n\n${material}`,
    maxTokens: 2500,
    timeoutMs: 150_000,
  })
  const last = recent[recent.length - 1]
  let abstract = isTalkRead ? oneLine(last?.asked ?? '', 200) : 'The work as the last commits show it.'
  let title = 'work in hand'
  let body = `## Where the work stands\nThe note's writer gave no answer; this is the last exchange as it was.\n\n**Asked:** ${last?.asked.slice(0, 1500) ?? ''}\n\n**Answered:** ${last?.answered.slice(-2500) ?? ''}`
  if (reply.isAnswered) {
    const text = reply.text.trim()
    const cut = text.indexOf('\n---')
    const head = cut < 0 ? text : text.slice(0, cut)
    abstract = oneLine(/^ABSTRACT:\s*(.+)$/m.exec(head)?.[1] ?? abstract, 300)
    title = oneLine(/^TITLE:\s*(.+)$/m.exec(head)?.[1] ?? title, 60)
    if (cut >= 0) body = text.slice(cut + 4).trim()
  }
  const files = settings.files ? [...new Set(recent.flatMap(one => one.files))] : []
  const now = new Date(await $.clock.now())
  const stamp = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
  const time = `${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}`
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'work'
  // The folder's own separator: a backslash on Windows, a slash elsewhere.
  const path = `${folder}${sepOf(folder)}${stamp}-${time}-${slug}.md`
  const note = [
    `TASK: ${abstract}`,
    '',
    `# Hand-off: ${title}`,
    '',
    `- Written: ${stamp} ${time.slice(0, 2)}:${time.slice(2)}, ${
      isTalkRead
        ? `from ${recent.length === all.length ? `all ${recent.length}` : `the last ${recent.length}`} exchange${recent.length === 1 ? '' : 's'} of the conversation`
        : 'from the git commits alone (no conversation)'
    }`,
    `- Project folder: ${cwd}`,
    `- Conversation: ${await $.session.id()} (still resumable for the details)`,
    ...(isMany
      ? ['- Git repos:', ...repos.map(repo => `  - ${repo.root} (branch ${repo.branch || 'detached'})`)]
      : repos.map(repo => `- Git branch: ${repo.branch || '(detached)'}`)),
    '',
    ...(sddFiles.length > 0
      ? ['## Spec (SDD)', 'The plan is in these files; this note does not repeat it.', ...sddFiles.map(file => `- ${file}`), '']
      : []),
    body,
    '',
    ...repos.flatMap(repo => [
      `## Last ${settings.commits} commits${nameOf(repo)}`,
      `Newest first. Read them (\`git ${isMany ? `-C "${repo.root}" ` : ''}show <hash>\`) for what the work looked like as it was committed.`,
      ...(repo.commits.length > 0 ? repo.commits.map(line => `- ${line}`) : ['- (no commits yet)']),
      '',
      ...(settings.pending && repo.pending.length > 0 ? [`## Not committed yet${nameOf(repo)}`, '```', ...repo.pending, '```', ''] : []),
    ]),
    ...(files.length > 0 ? ['## Files changed in these exchanges', ...files.map(file => `- ${file}`), ''] : []),
  ].join('\n')
  await $.fs.write(path, note)

  return { path, abstract }
}

/** After the note: the conversation is cleared and starts again from it. */
async function startFrom($: EngineInterface, path: string): Promise<void> {
  await $.command.run({ command: 'clear' }).catch(() => undefined)
  await $.clock.sleep(600)
  // Where nobody is there to give a go-ahead (claude -p, automatic work), the work goes on.
  const text = isInteractive
    ? `Read the hand-off note at "${path}" and continue the work from it. Start by telling me, in two or three lines, what you understand the task and the next step to be, then wait for my go-ahead.`
    : `Read the hand-off note at "${path}" and continue the work from it at once, from its next step.`
  await $.prompt
    .submit({
      text,
      asUser: true,
    })
    .catch(() => undefined)
}

/**
 * What each control of the setup does, by its id, as the last drawing made
 * them: the `ui.message` hook runs the one the setup's drawing posts.
 */
const setupActions = new Map<string, () => void>()

/**
 * The setup: four pages (Place, Conversation, Commits, Auto) of options that
 * are only marked until Save. It is drawn by its own surface module
 * (./setup-client.tsx), which every key reaches once a click has given it the
 * focus: Up and Down between rows, Left and Right along one, Enter presses.
 * In a pane (`isPane`) the pane draws the frame; in the band, this does.
 */
function drawSetup($: EngineInterface, columns: number, elements: ElementTable, isPane: boolean): JSX.Element {
  const { Box, Client, Text } = elements as ElementTable<'terminal'>
  const redraw = (): void => $.ui.invalidate('ui.render')
  const inner = isPane ? Math.max(40, columns - 2) : Math.max(48, Math.min(columns - 4, 78))
  const fit = (text: string, room: number): string => (text.length <= room ? text : `…${text.slice(text.length - room + 1)}`)
  setupActions.clear()
  const act = (id: string, fn: () => void): string => {
    setupActions.set(id, fn)

    return id
  }

  const choosePlace = (place: Place): void => {
    setup.place = place
    setup.problem = ''
    redraw()
  }
  const browse = (): void => {
    if (setup.isPicking) return
    setup.isPicking = true
    setup.place = 'chosen'
    setup.problem = ''
    redraw()
    void (async () => {
      const folder = await pickFolder($, setup.chosen || setup.cwd)
      setup.isPicking = false
      if (folder === undefined) {
        setup.place = 'typed'
        setup.problem = 'No folder window could be opened here: type the folder instead.'
      } else if (folder !== '') {
        setup.chosen = folder
      }
      redraw()
    })().catch(() => {
      setup.isPicking = false
      redraw()
    })
  }
  const close = (): void => {
    setup.isOpen = false
    setup.then = undefined
    setup.isPicking = false
    if (setup.inPane) void $.ui.close({ id: SETUP_PANE }).catch(() => undefined)
    setup.inPane = false
    void releasePrompt($)
    redraw()
  }
  const save = (): void => {
    const folder = setup.place === 'here' ? hereOf(setup.cwd) : setup.place === 'chosen' ? setup.chosen : folderFrom(setup.typed, setup.cwd)
    if (setup.refs.exchanges === NO_EXCHANGES && setup.refs.commits === 0) {
      setup.page = 'conversation'
      setup.problem = 'A note needs something to refer to: choose a conversation or a git commit amount.'
      redraw()

      return
    }
    if (folder === '') {
      setup.page = 'place'
      setup.problem = setup.place === 'chosen' ? 'Choose a folder first (Browse).' : 'Type a folder first.'
      redraw()

      return
    }
    // A typed Auto fill is checked here: outside the bounds (or none typed) it is refused, nothing is kept.
    const typedFill = setup.autoTyped === '' ? Number.NaN : Number(setup.autoTyped)
    if (setup.autoOwn && !(isAutoFill(typedFill) && typedFill !== 0)) {
      setup.page = 'auto'
      setup.problem = `Auto: type a whole number from ${AUTO_MIN} to ${AUTO_MAX}, or pick one above.`
      redraw()

      return
    }
    const refs = setup.autoOwn ? { ...setup.refs, auto: typedFill } : setup.refs
    void (async () => {
      await keepSettings($, setup.cwd, { folder, ...refs })
      isSeenHere = true
      close()
      $.ui.toast('Hand-off settings saved for this project. Press HAND-OFF or type /handoff to hand off.')
    })().catch(() => undefined)
  }

  const radio = (isOn: boolean, label: string): string => `${isOn ? '(●)' : '( )'} ${label}`
  // One choice per row, so Up and Down go where the eye does.
  const one = (id: string, isOn: boolean, label: string, fn: () => void, note?: string): SetupLine => ({
    kind: 'items',
    items: [{ id: act(id, fn), label: radio(isOn, label), isOn }],
    ...(note === undefined || note === '' ? {} : { note }),
  })
  const amounts = (
    key: string,
    values: readonly number[],
    chosen: number,
    nameOf: (n: number) => string,
    pick: (n: number) => void,
    isShut: (n: number) => boolean = () => false,
  ): SetupLine[] => values.filter(value => !isShut(value)).map(value => one(`${key}-${value}`, value === chosen, nameOf(value), () => pick(value)))
  const about = (text: string): SetupLine => ({ kind: 'text', text: ` ${text}`, isDim: true })
  const gap: SetupLine = { kind: 'text', text: '' }

  const page: SetupLine[] =
    setup.page === 'place'
      ? [
          about("where this project's notes are kept"),
          one('place-here', setup.place === 'here', `A "${FOLDER}" folder in this project`, () => choosePlace('here'), fit(hereOf(setup.cwd), 40)),
          one('place-chosen', setup.place === 'chosen', 'A folder I choose', () => choosePlace('chosen'), setup.isPicking ? 'pick one in the folder window' : fit(setup.chosen, 40)),
          ...(setup.place === 'chosen'
            ? [{ kind: 'items' as const, lead: 4, items: [{ id: act('place-browse', browse), label: setup.isPicking ? 'Choosing...' : 'Browse...' }] }]
            : []),
          one('place-typed', setup.place === 'typed', 'A path I type', () => choosePlace('typed')),
          ...(setup.place === 'typed'
            ? [{ kind: 'input' as const, id: 'place-input', lead: 4, value: setup.typed, placeholder: 'type a full path, or a folder inside this project' }]
            : []),
        ]
      : setup.page === 'conversation'
        ? [
            about('the last exchanges each note is written from'),
            ...amounts(
              'conversation',
              EXCHANGE_AMOUNTS,
              setup.refs.exchanges,
              n => (n === 0 ? 'All of the conversation (a longer, costlier note)' : n === NO_EXCHANGES ? 'None: from the git commits alone' : `The last ${n}`),
              n => {
                setup.refs = { ...setup.refs, exchanges: n }
                setup.problem = ''
                redraw()
              },
              n => n === NO_EXCHANGES && setup.refs.commits === 0,
            ),
          ]
        : setup.page === 'commits'
          ? [
              about('the last git commits each note names, with what is not committed'),
              ...amounts(
                'commits',
                COMMIT_AMOUNTS,
                setup.refs.commits,
                n => (n === 0 ? 'None: no git in the note' : `The last ${n}`),
                n => {
                  setup.refs = { ...setup.refs, commits: n }
                  setup.problem = ''
                  redraw()
                },
                n => n === 0 && setup.refs.exchanges === NO_EXCHANGES,
              ),
            ]
          : [
              about('hand off by itself, at the end of a reply, once the context is this full'),
              ...amounts('auto', AUTO_AMOUNTS, setup.autoOwn ? Number.NaN : setup.refs.auto, n => (n === 0 ? 'Off: only by HAND-OFF or /handoff' : `At ${n}% full`), n => {
                setup.refs = { ...setup.refs, auto: n }
                setup.autoOwn = false
                setup.problem = ''
                redraw()
              }),
              one('auto-own', setup.autoOwn, `A percent I type (${AUTO_MIN} to ${AUTO_MAX})`, () => {
                setup.autoOwn = true
                setup.problem = ''
                redraw()
              }),
              ...(setup.autoOwn
                ? [{ kind: 'input' as const, id: 'auto-input', lead: 4, value: setup.autoTyped, placeholder: `type the percent, ${AUTO_MIN} to ${AUTO_MAX}` }]
                : []),
            ]
  const tab = (id: Page, label: string): SetupItem => ({
    id: act(`tab-${id}`, () => {
      setup.page = id
      setup.problem = ''
      redraw()
    }),
    label,
    isOn: setup.page === id,
  })
  const lines: SetupLine[] = [
    { kind: 'items', items: [tab('place', 'Place'), tab('conversation', 'Conversation'), tab('commits', 'Commits'), tab('auto', 'Auto')] },
    gap,
    ...page,
    setup.problem === '' ? gap : { kind: 'text', text: ` ${setup.problem}`, color: AMBER },
    {
      kind: 'items',
      items: [
        { id: act('save', save), label: 'Save' },
        { id: act('cancel', close), label: 'Cancel' },
      ],
    },
  ]
  setupLines = lines
  const body = <Client key="hand-off-setup-keys" module="./setup-client.tsx" props={{ lines, cursor: setup.cursor, accent: CALM, ink: KEY_INK }} width={inner} />
  if (isPane) return body
  const title = 'HAND-OFF'
  const heading = ' set up for this project '

  return (
    <Box key="hand-off-setup" flexDirection="column" marginTop={1}>
      <Text>
        <Text dimColor>{'╭─ '}</Text>
        <Text weight="bold" color={CALM}>
          {title}
        </Text>
        <Text dimColor>{` ·${heading}${'─'.repeat(Math.max(0, inner - title.length - heading.length - 2))}╮`}</Text>
      </Text>
      <Box flexDirection="row">
        <Text dimColor>{'│ '}</Text>
        {body}
        <Text dimColor>{' │'}</Text>
      </Box>
      <Text dimColor>{`╰${'─'.repeat(inner + 2)}╯`}</Text>
    </Box>
  )
}

/** The hand-off by itself: running now, and whether it already ran since the context last was under the fill. */
const auto = { isRunning: false, isAbove: false }

/**
 * The hand-off itself, as /handoff runs it: `args` as typed ("", "keep",
 * "setup [folder]"); `isByItself` for the one this mod starts at the Auto
 * fill, which never waits on the settings. Answers the text to show.
 */
async function handOff($: EngineInterface, args: string, isByItself: boolean): Promise<{ text: string }> {
  try {
    const setupOf = /^setup\b\s*(.*)$/i.exec(args.trim())
    if (setupOf !== null) {
      // A folder named: that project's settings, not this session's.
      const folder = (setupOf[1] ?? '').trim().replace(/^"(.*)"$/, '$1').replace(/[\\/]+$/, '')
      await openSetup($, undefined, folder === '' ? undefined : folder)

      return { text: folder === '' ? 'Hand-off setup is open above the prompt.' : `Hand-off setup for ${folder} is open above the prompt.` }
    }
    const isKept = /^keep\b/i.test(args.trim())
    if (gauge.isWriting) return { text: 'A hand-off note is already being written.' }
    const cwd = await projectRoot($)
    let settings = await settingsOf($, cwd)
    // The first hand-off asked for in this conversation shows the settings
    // first; one this mod starts by itself (the Auto fill) never waits on them.
    if (settings !== undefined && isInteractive && !isSeenHere && !isByItself) {
      await openSetup($, { isKept })

      return { text: 'The hand-off settings for this conversation are open above the prompt. Save them, then press HAND-OFF again.' }
    }
    if (settings === undefined) {
      if (isInteractive) {
        // Set up above the prompt; saving runs the hand-off again.
        await openSetup($, { isKept })

        return { text: 'Set up hand-off for this project above the prompt first: where the notes go, and what they refer to. After saving, run /handoff again.' }
      }
      settings = { folder: hereOf(cwd), ...DEFAULT_REFS }
    }
    $.ui.toast('Writing the hand-off note...')
    gauge.isWriting = true
    $.ui.invalidate('ui.render')
    const written = await writeNote($, settings).catch((err: unknown) => ({ problem: `The hand-off note could not be written: ${String(err).slice(0, 160)}` }))
    gauge.isWriting = false
    $.ui.invalidate('ui.render')
    if ('problem' in written) return { text: written.problem }
    if (isKept) return { text: `Hand-off note written: ${written.path}\n\nTASK: ${written.abstract}` }
    // Once this command has answered: clear, and pick the work up from the note.
    $.clock.after(400, () => void startFrom($, written.path))

    return { text: `Hand-off note written: ${written.path}\n\nStarting a fresh conversation from it. This conversation stays in the list, should you need it.` }
  } catch (err) {
    return { text: `The hand-off could not run: ${String(err).slice(0, 300)}` }
  }
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    isInteractive = e.isInteractive
    isSeenHere = false
    gauge.percent = (await $.session.usage().catch(() => undefined))?.context.percent
    gauge.isAsked = true
    void findDashboard($).catch(() => undefined)
    await $.command
      .register({
        name: 'handoff',
        description: 'Compact by hand-off: write a note of the current work to the hand-off folder and start fresh from it',
        argumentHint: '[keep: write the note and stay here | setup [folder]: where notes go, what they refer to (this project, or the folder named)]',
      })
      .catch(() => undefined)
    // The dashboard may register its command after this mod first looked:
    // look again now, and once more a moment later, so the tab is never left undrawn.
    void findDashboard($).catch(() => undefined)
    $.clock.after(1000, () => void findDashboard($).catch(() => undefined))

    return next(e)
  })

  on('command.run', { command: 'handoff' }, async ($, e) =>
    handOff($, e.args, e.origin.kind === 'plugin' && e.origin.name === 'hand-off'),
  )

  // A hand-off by itself: at the end of a main reply that answered (not one
  // interrupted or failed), once the context is past the project's fill.
  // Only the main loop's reply: a subagent's turn (an executor reporting)
  // carries its agentId and is passed by. The hand-off runs here directly:
  // a plugin's own $.command.run never reaches its own command.run hook, so
  // "/handoff" run from here was answered by nobody.
  // Once per crossing: after it ran (or failed), it waits until a reply ends
  // under the fill again (the fresh conversation's first one) before it can
  // run again; and never while one is running.
  on('turn.complete', async ($, e, next) => {
    const done = await next(e)
    if (e.agentId !== undefined || e.reason !== 'answer' || gauge.isWriting || setup.isOpen || auto.isRunning) return done
    void (async () => {
      const percent = (await $.session.usage()).context.percent
      if (percent === undefined) return
      const settings = await settingsOf($, await projectRoot($))
      if (settings === undefined || settings.auto === 0 || percent < settings.auto) {
        auto.isAbove = false

        return
      }
      if (auto.isAbove || auto.isRunning) return
      auto.isAbove = true
      auto.isRunning = true
      try {
        $.ui.toast(`Context ${Math.round(percent)}% full: handing off by itself.`)
        const { text } = await handOff($, '', true)
        $.ui.toast(text)
      } finally {
        auto.isRunning = false
      }
    })().catch(() => undefined)

    return done
  })

  // The other mod of the series may be installed or removed between turns.
  on('turn.start', ($, e, next) => {
    void findDashboard($).catch(() => undefined)

    return next(e)
  })

  on('session.measure', ($, e, next) => {
    const was = gauge.percent
    gauge.percent = e.context.percent
    if (Math.round(was ?? 0) !== Math.round(gauge.percent ?? 0)) $.ui.invalidate('ui.render')

    return next(e)
  })

  on('ui.render', { component: 'Pane', requestId: SETUP_PANE }, ($, e, next) => {
    if (!setup.isOpen) return next(e)

    return drawSetup($, e.props.bodyColumns, $.ui.resolve(e), true)
  })

  // What the setup's drawing posts: a control pressed, or the path box typed in.
  on('ui.message', ($, e, next) => {
    if (e.element !== 'hand-off-setup-keys') return next(e)
    const data = e.data as SetupPost
    if (typeof data === 'object' && data !== null && 'key' in data && data.ctrl !== true && data.meta !== true) setupKey($, data.key)
    if (typeof data === 'object' && data !== null && 'pick' in data) {
      setup.cursor = data.pick
      setupKey($, 'return')
    }

    return next(e)
  })

  // While the setup is open it holds the prompt bar, as a dialog would: each
  // key pressed there is the setup's (the bar's own text and caret stay put).
  on('prompt.edit', ($, e, next) => {
    if (!setup.isOpen || setup.draft === undefined) return next(e)
    const key = e.key?.key ?? ''
    if (e.key?.ctrl !== true && e.key?.meta !== true) setupKey($, key, e.inputText)
    // Enter, or anything typed, may still land in the bar: the bar is put back as held.
    if (key === 'return' || e.inputText !== '') $.clock.after(0, () => void holdPrompt($))

    return { text: HOLD_TEXT, cursor: HOLD_CURSOR }
  })
  // Enter is the setup's too: nothing is sent while it is open.
  on('prompt.submit', ($, e, next) => {
    if (!setup.isOpen || setup.draft === undefined) return next(e)
    setupKey($, 'return')
    void holdPrompt($)

    return { drop: 'The hand-off setup is open: it has the keys until Save or Cancel.' }
  })
  // A recall from the history, a clear or an undo would take the bar from it: it is held again.
  on('prompt.change', ($, e, next) => {
    if (setup.isOpen && setup.draft !== undefined && e.text !== HOLD_TEXT && !(e.origin.kind === 'plugin' && e.origin.name === 'hand-off')) {
      if (e.origin.kind === 'history') setupKey($, 'up')
      void holdPrompt($)
    }

    return next(e)
  })

  // Esc, or the pane's close mark: the setup is left unsaved.
  on('ui.close', ($, e, next) => {
    if (e.id === SETUP_PANE && e.origin.kind !== 'plugin') {
      void releasePrompt($)
      setup.isOpen = false
      setup.inPane = false
      setup.then = undefined
      setup.isPicking = false
      $.ui.invalidate('ui.render')
    }

    return next(e)
  })

  // The button: always in the band above the prompt.
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    bandId = e.requestId ?? bandId
    const rest = await next(e)
    if (e.surface !== 'terminal' || e.props.hasSurvey) return rest
    // After a reload of the mod: the figure is asked once, and drawn when it is in.
    if (!gauge.isAsked) {
      gauge.isAsked = true
      void findDashboard($).catch(() => undefined)
      void $.session
        .usage()
        .then(usage => {
          gauge.percent = usage.context.percent
          $.ui.invalidate('ui.render')
        })
        .catch(() => undefined)
    }
    const { Box, Button, Input, Text } = $.ui.resolve(e)
    // The setup, where no dialog pane could be opened for it: drawn here, framed.
    if (setup.isOpen && !setup.inPane) {
      return (
        <Box flexDirection="column">
          {rest}
          {drawSetup($, e.props.bodyColumns, $.ui.resolve(e), false)}
        </Box>
      )
    }
    // With the dashboard there, the button is its to draw.
    if (gauge.hasDashboard) return rest
    const percent = gauge.percent
    const press = (): void => {
      if (gauge.isWriting) return
      void $.command.run({ command: 'handoff' }).catch(() => undefined)
    }
    const openSettings = (): void => void openSetup($, undefined).catch(() => undefined)

    // The button sits in a small frame drawn as the dashboard mod's panels are
    // (one series: the same dim, round border). Its label's color follows the
    // context as a gauge's does (calm blue, amber from half full, red above
    // 80%); beside it, how full the context is.
    const tint = percent === undefined || percent <= TIME_FROM ? CALM : percent > 80 ? RED : AMBER
    const label = gauge.isWriting ? ' WRITING...  ' : ' HAND-OFF  '
    // Its other part, in the same area in front of the label: three bars for the settings.
    // The settings mark: three bars, one cell wide (a gear is drawn as an emoji, wider than its cell).
    const settings = ' \u2261 '
    const settingsCells = 3
    const beside = percent === undefined ? '' : `  context ${Math.round(percent)}% full`

    return (
      <Box flexDirection="column">
        {rest}
        <Box key="hand-off-box" flexDirection="column" marginTop={1}>
          <Text dimColor>{`\u256d${'\u2500'.repeat(label.length + settingsCells)}\u256e`}</Text>
          <Box flexDirection="row">
            <Text dimColor>{'\u2502'}</Text>
            <Button key="hand-off-setup" plain label="Hand-off settings" onPress={openSettings}>
              <Text color={tint}>
                {settings}
              </Text>
            </Button>
            <Button key="hand-off" plain label="Hand-off" onPress={press}>
              <Text color={tint} weight="bold">
                {label}
              </Text>
            </Button>
            <Text dimColor>{`\u2502${beside}`}</Text>
          </Box>
          <Text dimColor>{`\u2570${'\u2500'.repeat(label.length + settingsCells)}\u256f`}</Text>
        </Box>
      </Box>
    )
  })
}
