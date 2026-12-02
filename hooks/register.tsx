import type { EngineInterface, Register, SessionMessage } from 'claude-code'

// /handoff: a way to compact a conversation that keeps the work, not the talk.
//
// It picks the current work up from the last 5 to 10 exchanges of the
// conversation (what the person asked, what Claude did and answered) and,
// where the project is in git, from its last five commits; has a model write
// a short note from those; and keeps the note as a file in the project's
// "hand-off record" folder. The note opens with one sentence that tells the
// next agent what the task is.
//
//   /handoff        writes the note, then clears the conversation and starts
//                   again from the note (the old conversation stays resumable)
//   /handoff keep   writes the note and stays in this conversation
//
// A HAND-OFF button always shows in the band above the prompt, in a small
// frame drawn as the dashboard mod's panels are: pressing it is /handoff.
// Beside it, how full the context is.
//
// One of a series with the dashboard mod. Each works alone; where both are
// installed they show as one: the dashboard draws the button above its
// panels and this mod leaves its own out. (The dashboard is known to be
// there by its /dashboard command being listed.)
//
// Only the last exchanges are read, never the whole conversation: that keeps
// the note about the work in hand, and the writing cheap.

const FOLDER = 'hand-off record'
const MIN_EXCHANGES = 5
const MAX_EXCHANGES = 10
const MAX_CHARS = 36_000
const COMMITS = 5
/** From this fill of the context, in percent, the button's note says it is time. */
const TIME_FROM = 50

const CALM = '#7aa2f7'
/** The button's own fill inside its frame, and its label's color under the pointer (on the tint). */
const KEY_FILL = '#2b3345'
const KEY_INK = '#1b1f27'
const AMBER = '#e0af4f'
const RED = '#e5534b'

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
type Exchange = { asked: string; did: string[]; files: string[]; answered: string }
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
      now = { asked: message.text.trim(), did: [], files: [], answered: '' }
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

/** The last exchanges: ten where they fit the room, never fewer than five. */
function recentOf(all: readonly Exchange[]): Exchange[] {
  let recent = all.slice(-MAX_EXCHANGES)
  const size = (list: readonly Exchange[]): number => list.reduce((sum, one, at) => sum + textOf(one, at + 1).length, 0)
  while (recent.length > MIN_EXCHANGES && size(recent) > MAX_CHARS) recent = recent.slice(1)

  return recent
}

async function git($: EngineInterface, cwd: string, args: readonly string[]): Promise<string> {
  const ran = await $.process.run(['git', '-C', cwd, ...args], { timeoutMs: 15_000 }).catch(() => undefined)

  return ran !== undefined && ran.exitCode === 0 ? ran.stdout.trim() : ''
}

/** The branch, the last five commits and what is not committed; undefined outside git. */
async function gitOf($: EngineInterface, cwd: string): Promise<Git | undefined> {
  if ((await git($, cwd, ['rev-parse', '--is-inside-work-tree'])) !== 'true') return undefined
  const log = await git($, cwd, ['log', `-${COMMITS}`, '--date=short', '--pretty=format:%h | %ad | %s'])
  const status = await git($, cwd, ['status', '--short'])

  return {
    branch: await git($, cwd, ['branch', '--show-current']),
    commits: log === '' ? [] : log.split(/\r?\n/),
    pending: status === '' ? [] : status.split(/\r?\n/).slice(0, 30),
  }
}

const SYSTEM =
  'You write hand-off notes: short notes that let another AI coding agent, who has seen nothing of the conversation, pick the work up at once. You write only what the material says.'

const RULES = [
  'Below are the last exchanges of a conversation between a person and an AI coding assistant, oldest first, and, where the project is in git, its last commits. Write the hand-off note for the agent who continues this work in a new conversation.',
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
  'Write plainly and briefly: the whole note under 400 words. The newest exchanges count most: where an older one was overtaken, say only how things are now. Never invent a file, a result or a decision.',
].join('\n')

type Written = { path: string; abstract: string } | { problem: string }

/** Writes the note, and answers where it is. */
async function writeNote($: EngineInterface): Promise<Written> {
  const cwd = await $.session.cwd()
  const all = exchangesOf(await $.session.messages())
  if (all.length === 0) return { problem: 'There is nothing to hand off yet: this conversation has no exchange.' }
  const recent = recentOf(all)
  const repo = await gitOf($, cwd)
  const material = [
    recent.map((one, at) => textOf(one, at + 1)).join('\n\n'),
    repo === undefined
      ? 'GIT: the project is not in git.'
      : `GIT: branch ${repo.branch || '(detached)'}\nLast commits, newest first:\n${repo.commits.join('\n') || '(none)'}`,
  ].join('\n\n')
  const reply = await $.model.complete({
    model: 'sonnet',
    system: SYSTEM,
    prompt: `${RULES}\n\n${material}`,
    maxTokens: 2500,
    timeoutMs: 150_000,
  })
  const last = recent[recent.length - 1]
  let abstract = oneLine(last?.asked ?? '', 200)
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
  const files = [...new Set(recent.flatMap(one => one.files))]
  const now = new Date(await $.clock.now())
  const stamp = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
  const time = `${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}`
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'work'
  // The project folder's own separator: a backslash on Windows, a slash elsewhere.
  const sep = cwd.includes('\\') ? '\\' : '/'
  const path = `${cwd.replace(/[\\/]+$/, '')}${sep}${FOLDER}${sep}${stamp}-${time}-${slug}.md`
  const note = [
    `TASK: ${abstract}`,
    '',
    `# Hand-off: ${title}`,
    '',
    `- Written: ${stamp} ${time.slice(0, 2)}:${time.slice(2)}, from the last ${recent.length} exchange${recent.length === 1 ? '' : 's'} of the conversation`,
    `- Project folder: ${cwd}`,
    `- Conversation: ${await $.session.id()} (still resumable for the details)`,
    ...(repo === undefined ? [] : [`- Git branch: ${repo.branch || '(detached)'}`]),
    '',
    body,
    '',
    ...(repo === undefined
      ? []
      : [
          `## Last ${COMMITS} commits`,
          'Newest first. Read them (`git show <hash>`) for what the work looked like as it was committed.',
          ...(repo.commits.length > 0 ? repo.commits.map(line => `- ${line}`) : ['- (no commits yet)']),
          '',
          ...(repo.pending.length > 0 ? ['## Not committed yet', '```', ...repo.pending, '```', ''] : []),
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
  await $.prompt
    .submit({
      text: `Read the hand-off note at "${path}" and continue the work from it. Start by telling me, in two or three lines, what you understand the task and the next step to be, then wait for my go-ahead.`,
      asUser: true,
    })
    .catch(() => undefined)
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    gauge.percent = (await $.session.usage().catch(() => undefined))?.context.percent
    gauge.isAsked = true
    void findDashboard($).catch(() => undefined)
    await $.command
      .register({
        name: 'handoff',
        description: 'Compact by hand-off: write a note of the current work to "hand-off record" and start fresh from it',
        argumentHint: '[keep: write the note and stay here]',
      })
      .catch(() => undefined)

    return next(e)
  })

  on('command.run', { command: 'handoff' }, async ($, e) => {
    const isKept = /^keep\b/i.test(e.args.trim())
    if (gauge.isWriting) return { text: 'A hand-off note is already being written.' }
    $.ui.toast('Writing the hand-off note...')
    gauge.isWriting = true
    $.ui.invalidate('ui.render')
    const written = await writeNote($).catch((err: unknown) => ({ problem: `The hand-off note could not be written: ${String(err).slice(0, 160)}` }))
    gauge.isWriting = false
    $.ui.invalidate('ui.render')
    if ('problem' in written) return { text: written.problem }
    if (isKept) return { text: `Hand-off note written: ${written.path}\n\nTASK: ${written.abstract}` }
    // Once this command has answered: clear, and pick the work up from the note.
    $.clock.after(400, () => void startFrom($, written.path))

    return { text: `Hand-off note written: ${written.path}\n\nStarting a fresh conversation from it. This conversation stays in the list, should you need it.` }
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

  // The button: always in the band above the prompt.
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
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
    // With the dashboard there, the button is its to draw.
    if (gauge.hasDashboard) return rest
    const percent = gauge.percent
    const { Box, Button, Text } = $.ui.resolve(e)
    const press = (): void => {
      if (gauge.isWriting) return
      void $.command.run({ command: 'handoff' }).catch(() => undefined)
    }

    // The button sits in a small frame drawn as the dashboard mod's panels are
    // (one series: the same dim, round border). Its label's color follows the
    // context as a gauge's does (calm blue, amber from half full, red above
    // 80%); beside it, how full the context is.
    const tint = percent === undefined || percent <= TIME_FROM ? CALM : percent > 80 ? RED : AMBER
    const label = gauge.isWriting ? '  WRITING...  ' : '  HAND-OFF  '
    const beside = percent === undefined ? '' : `  context ${Math.round(percent)}% full`

    return (
      <Box flexDirection="column">
        {rest}
        <Box key="hand-off-box" flexDirection="column" marginTop={1}>
          <Text dimColor>{`\u256d${'\u2500'.repeat(label.length)}\u256e`}</Text>
          <Box flexDirection="row">
            <Text dimColor>{'\u2502'}</Text>
            <Button key="hand-off" plain label="Hand-off" onPress={press} hover={{ backgroundColor: tint, color: KEY_INK }}>
              <Text color={tint} backgroundColor={KEY_FILL} weight="bold">
                {label}
              </Text>
            </Button>
            <Text dimColor>{`\u2502${beside}`}</Text>
          </Box>
          <Text dimColor>{`\u2570${'\u2500'.repeat(label.length)}\u256f`}</Text>
        </Box>
      </Box>
    )
  })
}
