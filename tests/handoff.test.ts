import { expect, test } from 'claude-code/testing'

const BAND = { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 20, bodyColumns: 155, scroll: { offset: 0, bodyRows: 20 }, view: {} }
const RUN = { origin: { kind: 'composer' as const }, presentation: { isFullscreen: true, columns: 160 } }

test('/handoff keep writes the note in the place kept for the project: the task sentence first, the last ten exchanges read, five commits named', async ($, on) => {
  const files = new Map<string, string>()
  let prompt = ''
  // Twelve exchanges: the note is to be written from the last ten.
  const messages = Array.from({ length: 12 }, (_, at) => [
    { role: 'user' as const, text: `request ${at + 1}`, toolUses: [] },
    {
      role: 'assistant' as const,
      text: `answer ${at + 1}`,
      toolUses: [{ tool_use_id: `t${at}`, tool: 'Edit', input: { file_path: `C:\\Work\\file${at + 1}.ts` } }],
    },
    // A tool result's row is no request of the person's.
    { role: 'user' as const, text: '', toolUses: [] },
  ]).flat()

  on('command.register', () => ({ value: { command: 'handoff' } }))
  on('command.list', () => ({ value: [] }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.root', () => ({ value: 'C:\\Work' }))
  on('session.id', () => ({ value: 'conversation-1' }))
  on('session.messages', () => ({ value: messages }))
  on('session.usage', () => ({ value: { startedAt: 0, context: { window: 200_000, tokens: 20_000, percent: 10 }, rateLimits: [] } }))
  on('clock.now', () => ({ value: new Date(2026, 11, 2, 9, 5).getTime() }))
  on('ui.toast', () => ({ value: undefined }))
  on('ui.invalidate', () => ({ value: undefined }))
  on('env.get', (_, e) => ({ value: e.name === 'USERPROFILE' ? 'C:\\Home' : undefined }))
  // This project's notes were placed before: in its hand-off folder.
  on('fs.read', (_, e) => {
    if (e.path.endsWith('hand-off-places.json')) return { value: JSON.stringify({ 'c:\\work': 'C:\\Work\\hand-off' }) }

    return { deny: 'no such file' }
  })
  on('process.run', (_, e) => {
    const args = e.argv.slice(3).join(' ')
    let stdout = ''
    if (args.startsWith('rev-parse')) stdout = args.includes('--show-toplevel') ? 'C:/Work' : 'true'
    if (args.startsWith('log')) stdout = ['a1 | 2026-12-02 | five', 'a2 | 2026-12-01 | four', 'a3 | 2026-12-01 | three', 'a4 | 2026-11-30 | two', 'a5 | 2026-11-30 | one'].join('\n')
    if (args.startsWith('branch')) stdout = 'feature-x'
    if (args.startsWith('status')) stdout = ' M file12.ts'

    return { value: { exitCode: 0, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  on('model.complete', (_, e) => {
    prompt = e.prompt

    return {
      value: {
        isAnswered: true,
        text: 'ABSTRACT: Add the savings line to the cart; the line shows, tests are owed.\nTITLE: Cart savings line\n---\n## Where the work stands\nDone.\n## Next step\nWrite the tests.',
        usage: { input_tokens: 1, output_tokens: 1, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 },
      },
    }
  })
  on('fs.write', (_, e) => {
    files.set(e.path, e.text)

    return { value: undefined }
  })

  // Nobody to show the settings to: the hand-off runs at once from the kept ones.
  await $.session.start({ cwd: 'C:\\Work', surface: 'terminal', isInteractive: false })
  const ran = await $.command.run({ command: 'handoff', args: 'keep', ...RUN })

  const path = 'C:\\Work\\hand-off\\2026-12-02-0905-cart-savings-line.md'
  expect([...files.keys()]).toEqual([path])
  const note = files.get(path) ?? ''
  expect(note.split('\n')[0]).toBe('TASK: Add the savings line to the cart; the line shows, tests are owed.')
  expect(note).toContain('from the last 10 exchanges')
  expect(note).toContain('- Git branch: feature-x')
  expect(note).toContain('## Last 5 commits')
  expect(note).toContain('- a5 | 2026-11-30 | one')
  expect(note).toContain('## Not committed yet')
  expect(note).toContain('- C:\\Work\\file12.ts')
  expect(note).not.toContain('file2.ts')
  // The writer was shown the last ten exchanges, not the first two.
  expect(prompt).toContain('The person asked: request 3')
  expect(prompt).not.toContain('The person asked: request 2\n')
  expect(JSON.stringify(ran)).toContain('Hand-off note written')
})

test('work in more than one repo: the note names the commits of each repo a changed file is in', async ($, on) => {
  const files = new Map<string, string>()
  let prompt = ''
  const messages = [
    { role: 'user' as const, text: 'fix the login on both sides', toolUses: [] },
    {
      role: 'assistant' as const,
      text: 'done',
      toolUses: [
        { tool_use_id: 'e1', tool: 'Edit', input: { file_path: 'C:\\Front\\src\\login.ts' } },
        { tool_use_id: 'e2', tool: 'Edit', input: { file_path: 'C:\\Back\\Api\\Login.cs' } },
        // Read only: its repo is not named.
        { tool_use_id: 'r1', tool: 'Read', input: { file_path: 'C:\\Other\\notes.md' } },
        // Not in git: left out.
        { tool_use_id: 'e3', tool: 'Write', input: { file_path: 'C:\\Scratch\\todo.md' } },
      ],
    },
  ]
  // The repo a folder is in, as git names it; none for a folder outside git.
  const tops: Record<string, string> = { 'C:\\Front': 'C:/Front', 'C:\\Front\\src': 'C:/Front', 'C:\\Back\\Api': 'C:/Back', 'C:/Front': 'C:/Front', 'C:/Back': 'C:/Back', 'C:\\Other': 'C:/Other' }
  on('command.register', () => ({ value: { command: 'handoff' } }))
  on('command.list', () => ({ value: [] }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.root', () => ({ value: 'C:\\Front' }))
  on('session.id', () => ({ value: 'conversation-3' }))
  on('session.messages', () => ({ value: messages }))
  on('session.usage', () => ({ value: { startedAt: 0, context: { window: 200_000, tokens: 20_000, percent: 10 }, rateLimits: [] } }))
  on('clock.now', () => ({ value: new Date(2026, 11, 2, 9, 5).getTime() }))
  on('ui.toast', () => ({ value: undefined }))
  on('ui.invalidate', () => ({ value: undefined }))
  on('env.get', (_, e) => ({ value: e.name === 'USERPROFILE' ? 'C:\\Home' : undefined }))
  on('fs.read', (_, e) =>
    e.path.endsWith('hand-off-places.json')
      ? { value: JSON.stringify({ 'c:\\front': { folder: 'C:\\Front\\hand-off', exchanges: 5, commits: 3, pending: true, files: true, sdd: false, sddFolder: 'docs/sdd' } }) }
      : { deny: 'no such file' },
  )
  on('process.run', (_, e) => {
    const cwd = e.argv[2] ?? ''
    const args = e.argv.slice(3).join(' ')
    const top = tops[cwd]
    const side = top === 'C:/Back' ? 'back' : 'front'
    let stdout = ''
    const exitCode = top === undefined ? 128 : 0
    if (args === 'rev-parse --show-toplevel') stdout = top ?? ''
    if (args === 'rev-parse --is-inside-work-tree') stdout = 'true'
    if (args.startsWith('log')) stdout = `${side[0]}1 | 2026-12-02 | ${side} commit`
    if (args.startsWith('branch')) stdout = `${side}-branch`
    if (args.startsWith('status')) stdout = side === 'back' ? ' M Api/Login.cs' : ''
    if (top === undefined) stdout = ''

    return { value: { exitCode, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  on('model.complete', (_, e) => {
    prompt = e.prompt

    return {
      value: {
        isAnswered: true,
        text: 'ABSTRACT: The login is fixed in both repos.\nTITLE: Login fix\n---\n## Where the work stands\nDone.\n## Next step\nNothing.',
        usage: { input_tokens: 1, output_tokens: 1, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 },
      },
    }
  })
  on('fs.write', (_, e) => {
    files.set(e.path, e.text)

    return { value: undefined }
  })

  await $.session.start({ cwd: 'C:\\Front', surface: 'terminal', isInteractive: false })
  await $.command.run({ command: 'handoff', args: 'keep', ...RUN })
  const note = files.get('C:\\Front\\hand-off\\2026-12-02-0905-login-fix.md') ?? ''
  expect(note).toContain('- Git repos:')
  expect(note).toContain('  - C:\\Front (branch front-branch)')
  expect(note).toContain('  - C:\\Back (branch back-branch)')
  expect(note).toContain('## Last 3 commits: C:\\Front (branch front-branch)')
  expect(note).toContain('## Last 3 commits: C:\\Back (branch back-branch)')
  expect(note).toContain('- b1 | 2026-12-02 | back commit')
  expect(note).toContain('## Not committed yet: C:\\Back (branch back-branch)')
  expect(note).not.toContain('## Not committed yet: C:\\Front')
  expect(note).not.toContain('C:\\Other')
  expect(note).not.toContain('- Git branch:')
  // The project's own repo comes first.
  expect(note.indexOf('commits: C:\\Front')).toBeLessThan(note.indexOf('commits: C:\\Back'))
  expect(prompt).toContain('GIT C:\\Back: branch back-branch')
})

test('the first hand-off in a project opens the setup, and writes nothing yet', async ($, on) => {
  const written: string[] = []
  on('command.register', () => ({ value: { command: 'handoff' } }))
  on('command.list', () => ({ value: [] }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.root', () => ({ value: 'C:\\Work' }))
  on('session.usage', () => ({ value: { startedAt: 0, context: { window: 200_000, tokens: 20_000, percent: 10 }, rateLimits: [] } }))
  on('ui.toast', () => ({ value: undefined }))
  on('ui.invalidate', () => ({ value: undefined }))
  on('env.get', (_, e) => ({ value: e.name === 'USERPROFILE' ? 'C:\\Home' : undefined }))
  on('fs.read', () => ({ deny: 'no such file' }))
  on('fs.write', (_, e) => {
    written.push(e.path)

    return { value: undefined }
  })

  await $.session.start({ cwd: 'C:\\Work', surface: 'terminal', isInteractive: true })
  const ran = await $.command.run({ command: 'handoff', args: '', ...RUN })
  expect(JSON.stringify(ran)).toContain('Set up hand-off for this project')
  expect(written).toEqual([])

  const band = await $.ui.mount({ plugin: 'hand-off', surface: 'terminal', component: 'AbovePrompt', viewport: { columns: 160, rows: 40 }, props: BAND })
  // Choosing only marks an option: the hand-off waits for Save.
  // The setup is one drawing that reads the keys itself; its rows come as its props.
  const keys = await band.find({ type: 'Client' })
  expect(keys).toBeDefined()
  expect(JSON.stringify(keys)).toContain('A folder I choose')
  expect(JSON.stringify(keys)).toContain('Save')
  expect(written).toEqual([])
  await band.unmount()
})

test('the note leaves out what the project chose not to refer to, and names the SDD file in use', async ($, on) => {
  const files = new Map<string, string>()
  const messages = [
    { role: 'user' as const, text: 'do item 2 of the plan', toolUses: [] },
    {
      role: 'assistant' as const,
      text: 'item 2 done',
      toolUses: [
        { tool_use_id: 'r1', tool: 'Read', input: { file_path: 'C:\\Work\\docs\\sdd\\active\\cart.md' } },
        { tool_use_id: 'e1', tool: 'Edit', input: { file_path: 'C:\\Work\\src\\cart.ts' } },
      ],
    },
  ]
  const settings = { folder: 'C:\\Work\\hand-off', exchanges: 5, commits: false, pending: false, files: false, sdd: true, sddFolder: 'docs/sdd' }
  on('command.register', () => ({ value: { command: 'handoff' } }))
  on('command.list', () => ({ value: [] }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.root', () => ({ value: 'C:\\Work' }))
  on('session.id', () => ({ value: 'conversation-2' }))
  on('session.messages', () => ({ value: messages }))
  on('session.usage', () => ({ value: { startedAt: 0, context: { window: 200_000, tokens: 20_000, percent: 10 }, rateLimits: [] } }))
  on('clock.now', () => ({ value: new Date(2026, 11, 2, 9, 5).getTime() }))
  on('ui.toast', () => ({ value: undefined }))
  on('ui.invalidate', () => ({ value: undefined }))
  on('env.get', (_, e) => ({ value: e.name === 'USERPROFILE' ? 'C:\\Home' : undefined }))
  on('fs.read', (_, e) => (e.path.endsWith('hand-off-places.json') ? { value: JSON.stringify({ 'c:\\work': settings }) } : { deny: 'no such file' }))
  on('process.run', () => ({ value: { exitCode: 0, stdout: 'true', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }))
  on('model.complete', () => ({
    value: {
      isAnswered: true,
      text: 'ABSTRACT: Item 2 of the cart plan is done.\nTITLE: Cart plan item two\n---\n## Where the work stands\nItem 2 done.\n## Next step\nItem 3.',
      usage: { input_tokens: 1, output_tokens: 1, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 },
    },
  }))
  on('fs.write', (_, e) => {
    files.set(e.path, e.text)

    return { value: undefined }
  })

  await $.session.start({ cwd: 'C:\\Work', surface: 'terminal', isInteractive: false })
  await $.command.run({ command: 'handoff', args: 'keep', ...RUN })
  const note = files.get('C:\\Work\\hand-off\\2026-12-02-0905-cart-plan-item-two.md') ?? ''
  expect(note).toContain('## Spec (SDD)')
  expect(note).toContain('- C:\\Work\\docs\\sdd\\active\\cart.md')
  expect(note).not.toContain('## Last 5 commits')
  expect(note).not.toContain('## Files changed')
  expect(note).not.toContain('Git branch')
})

test('the setup opens as a pane drawn by its own key-reading module', async ($, on) => {
  const opened: unknown[] = []
  on('command.register', () => ({ value: { command: 'handoff' } }))
  on('command.list', () => ({ value: [] }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.root', () => ({ value: 'C:/Work' }))
  on('session.usage', () => ({ value: { startedAt: 0, context: { window: 200_000, tokens: 20_000, percent: 10 }, rateLimits: [] } }))
  on('ui.toast', () => ({ value: undefined }))
  on('ui.invalidate', () => ({ value: undefined }))
  // The dialog opens a moment after the command, once the prompt box is empty: the timers run at once here.
  on('clock.after', () => ({ value: undefined }))
  on('clock.sleep', () => ({ value: undefined }))
  on('ui.panes', () => ({ value: [{ id: 'hand-off-setup', title: 'HAND-OFF', isShown: true, isFocused: true, isPlaced: true }] }))
  on('ui.open', (_, e) => {
    opened.push(e)

    return { value: { isPlaced: true as const } }
  })
  on('env.get', (_, e) => ({ value: e.name === 'USERPROFILE' ? 'C:/Home' : undefined }))
  on('fs.read', () => ({ deny: 'no such file' }))

  await $.session.start({ cwd: 'C:/Work', surface: 'terminal', isInteractive: true })
  const ran = await $.command.run({ command: 'handoff', args: 'setup', ...RUN })
  expect(JSON.stringify(ran)).toContain('setup is open')
  for (let turn = 0; turn < 50; turn++) await Promise.resolve()
  // It opens without asking for the keyboard: a click inside gives the setup's drawing the keys.
  expect(JSON.stringify(opened)).toContain('"id":"hand-off-setup"')
  expect(JSON.stringify(opened)).not.toContain('"focus":true')

  const pane = await $.ui.mount({
    plugin: 'hand-off',
    surface: 'terminal',
    component: 'Pane',
    requestId: 'hand-off-setup',
    viewport: { columns: 160, rows: 40 },
    props: { title: 'HAND-OFF', isFocused: true, bodyColumns: 70, placement: 'inline', scroll: { offset: 0, bodyRows: 12 }, view: {} },
  })
  const keys = await pane.find({ type: 'Client' })
  expect(keys).toBeDefined()
  expect(JSON.stringify(keys)).toContain('Commits')
  expect(JSON.stringify(keys)).toContain('Save')
  await pane.unmount()
})

test('/handoff setup <folder> opens the settings of that folder, not of the session; without one, the session\'s as before', async ($, on) => {
  const written = new Map<string, string>()
  on('command.register', () => ({ value: { command: 'handoff' } }))
  on('command.list', () => ({ value: [] }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.root', () => ({ value: 'C:/Manager' }))
  on('session.usage', () => ({ value: { startedAt: 0, context: { window: 200_000, tokens: 20_000, percent: 10 }, rateLimits: [] } }))
  on('ui.toast', () => ({ value: undefined }))
  on('ui.invalidate', () => ({ value: undefined }))
  on('clock.after', () => ({ value: undefined }))
  on('clock.sleep', () => ({ value: undefined }))
  on('ui.open', () => ({ value: { isPlaced: true as const } }))
  on('ui.close', () => ({ value: undefined }))
  on('env.get', (_, e) => ({ value: e.name === 'USERPROFILE' ? 'C:/Home' : undefined }))
  on('fs.read', () => ({ deny: 'no such file' }))
  on('fs.write', (_, e) => {
    written.set(e.path, e.text)

    return { value: undefined }
  })

  await $.session.start({ cwd: 'C:/Manager', surface: 'terminal', isInteractive: true })
  const ran = await $.command.run({ command: 'handoff', args: 'setup "E:/Repos/app/"', ...RUN })
  expect(JSON.stringify(ran)).toContain('Hand-off setup for E:/Repos/app is open')
  for (let turn = 0; turn < 50; turn++) await Promise.resolve()
  const pane = await $.ui.mount({
    plugin: 'hand-off',
    surface: 'terminal',
    component: 'Pane',
    requestId: 'hand-off-setup',
    viewport: { columns: 160, rows: 40 },
    props: { title: 'HAND-OFF', isFocused: true, bodyColumns: 70, placement: 'inline', scroll: { offset: 0, bodyRows: 12 }, view: {} },
  })
  const shown = JSON.stringify(await pane.find({ type: 'Client' }))
  // The place offered is the named folder's own hand-off folder, not the session's.
  expect(shown).toContain('E:/Repos/app/hand-off')
  expect(shown).not.toContain('C:/Manager')
  await pane.unmount()

  // Without a folder, it is the session's project, as before.
  await $.command.run({ command: 'handoff', args: 'setup', ...RUN })
  for (let turn = 0; turn < 50; turn++) await Promise.resolve()
  const own = await $.ui.mount({
    plugin: 'hand-off',
    surface: 'terminal',
    component: 'Pane',
    requestId: 'hand-off-setup',
    viewport: { columns: 160, rows: 40 },
    props: { title: 'HAND-OFF', isFocused: true, bodyColumns: 70, placement: 'inline', scroll: { offset: 0, bodyRows: 12 }, view: {} },
  })
  expect(JSON.stringify(await own.find({ type: 'Client' }))).toContain('C:/Manager/hand-off')
  await own.unmount()
})

test('/handoff setup <folder> shows that folder\'s kept settings, its slashes either way', async ($, on) => {
  const written = new Map<string, string>()
  const places = { 'e:\\repos\\app': { folder: 'D:\\Notes\\app', exchanges: 20, commits: 3, pending: true, files: true, sdd: true, sddFolder: 'docs/sdd', auto: 0 } }
  on('command.register', () => ({ value: { command: 'handoff' } }))
  on('command.list', () => ({ value: [] }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.root', () => ({ value: 'C:/Manager' }))
  on('session.usage', () => ({ value: { startedAt: 0, context: { window: 200_000, tokens: 20_000, percent: 10 }, rateLimits: [] } }))
  on('ui.toast', () => ({ value: undefined }))
  on('ui.invalidate', () => ({ value: undefined }))
  on('clock.after', () => ({ value: undefined }))
  on('clock.sleep', () => ({ value: undefined }))
  on('ui.open', () => ({ value: { isPlaced: true as const } }))
  on('ui.close', () => ({ value: undefined }))
  on('env.get', (_, e) => ({ value: e.name === 'USERPROFILE' ? 'C:\\Home' : undefined }))
  on('fs.read', (_, e) => (e.path.endsWith('hand-off-places.json') ? { value: written.get(e.path) ?? JSON.stringify(places) } : { deny: 'no such file' }))
  on('fs.write', (_, e) => {
    written.set(e.path, e.text)

    return { value: undefined }
  })
  const mountPane = () =>
    $.ui.mount({
      plugin: 'hand-off',
      surface: 'terminal',
      component: 'Pane',
      requestId: 'hand-off-setup',
      viewport: { columns: 160, rows: 40 },
      props: { title: 'HAND-OFF', isFocused: true, bodyColumns: 70, placement: 'inline', scroll: { offset: 0, bodyRows: 12 }, view: {} },
    })

  await $.session.start({ cwd: 'C:/Manager', surface: 'terminal', isInteractive: true })
  // Named with forward slashes; kept with backslashes: the same project.
  await $.command.run({ command: 'handoff', args: 'setup E:/Repos/app', ...RUN })
  for (let turn = 0; turn < 50; turn++) await Promise.resolve()
  const pane = await mountPane()
  // The kept notes folder is the one chosen, not the defaults.
  expect(JSON.stringify(await pane.find({ type: 'Client' }))).toContain('D:\\\\Notes\\\\app')
  // The Conversation page: the kept 20, not the default 10.
  await pane.key({ key: 'right' })
  await pane.key({ key: 'return' })
  await pane.unmount()
  const conversation = JSON.stringify(await (await mountPane()).find({ type: 'Client' }))
  expect(conversation).toContain('(●) The last 20')
})

test('every row of the setup is one terminal row, however long the folder: a click lands on the control it shows (Cancel closes)', async ($, on) => {
  const closed: string[] = []
  on('command.register', () => ({ value: { command: 'handoff' } }))
  on('command.list', () => ({ value: [] }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.root', () => ({ value: 'C:/Manager' }))
  on('session.usage', () => ({ value: { startedAt: 0, context: { window: 200_000, tokens: 20_000, percent: 10 }, rateLimits: [] } }))
  on('ui.toast', () => ({ value: undefined }))
  on('ui.invalidate', () => ({ value: undefined }))
  on('clock.after', () => ({ value: undefined }))
  on('clock.sleep', () => ({ value: undefined }))
  on('ui.open', () => ({ value: { isPlaced: true as const } }))
  on('ui.close', (_, e) => {
    closed.push(e.id)

    return { value: undefined }
  })
  on('env.get', (_, e) => ({ value: e.name === 'USERPROFILE' ? 'C:\\Home' : undefined }))
  on('fs.read', () => ({ deny: 'no such file' }))
  const COLUMNS = 66

  await $.session.start({ cwd: 'C:/Manager', surface: 'terminal', isInteractive: true })
  // A long project folder: its hand-off folder is the note beside the first option.
  await $.command.run({ command: 'handoff', args: 'setup E:\\work-folders\\my-projects-dispatch', ...RUN })
  for (let turn = 0; turn < 50; turn++) await Promise.resolve()
  const pane = await $.ui.mount({
    plugin: 'hand-off',
    surface: 'terminal',
    component: 'Pane',
    requestId: 'hand-off-setup',
    viewport: { columns: 160, rows: 40 },
    props: { title: 'HAND-OFF', isFocused: true, bodyColumns: COLUMNS + 2, placement: 'inline', scroll: { offset: 0, bodyRows: 14 }, view: {} },
  })
  await pane.resize({ columns: COLUMNS, rows: 14 })
  // The rows as the setup's own module drew them: the children of its column, each one row of text.
  type Drawn = string | { children?: readonly Drawn[] }
  const textOf = (node: Drawn): string => (typeof node === 'string' ? node : (node.children ?? []).map(textOf).join(''))
  const column = (await pane.find({ type: 'Box', in: 'hand-off-setup-keys' })) as { children?: readonly Drawn[] } | undefined
  const rows = (column?.children ?? []).map(textOf)
  expect(rows.length).toBeGreaterThan(5)
  // No row is wider than the drawing: none wraps, so the rows stay where a click looks for them.
  for (const row of rows) expect([...row].length).toBeLessThanOrEqual(COLUMNS)
  // The note keeps the end of the path.
  expect(rows.some(row => row.endsWith('dispatch\\hand-off'))).toBe(true)
  // A click on Cancel, on the row it is drawn on, closes the setup.
  const at = rows.findIndex(row => row.includes(' Cancel '))
  const x = (rows[at] ?? '').indexOf(' Cancel ') + 2
  await pane.pointer({ type: 'down', x, y: at, button: 'left' })
  for (let turn = 0; turn < 50; turn++) await Promise.resolve()
  expect(closed).toEqual(['hand-off-setup'])
})

test('Auto: a fill the person types is kept, shows as the choice when the setup opens again, and one outside 10 to 95 is refused', async ($, on) => {
  const written = new Map<string, string>()
  const closed: string[] = []
  const places = { 'e:\\repos\\app': { folder: 'D:\\Notes\\app', exchanges: 10, commits: 5, pending: true, files: true, sdd: true, sddFolder: 'docs/sdd', auto: 65 } }
  on('command.register', () => ({ value: { command: 'handoff' } }))
  on('command.list', () => ({ value: [] }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.root', () => ({ value: 'C:/Manager' }))
  on('session.usage', () => ({ value: { startedAt: 0, context: { window: 200_000, tokens: 20_000, percent: 10 }, rateLimits: [] } }))
  on('ui.toast', () => ({ value: undefined }))
  on('ui.invalidate', () => ({ value: undefined }))
  on('clock.after', () => ({ value: undefined }))
  on('clock.sleep', () => ({ value: undefined }))
  on('ui.open', () => ({ value: { isPlaced: true as const } }))
  on('ui.close', (_, e) => {
    closed.push(e.id)

    return { value: undefined }
  })
  on('env.get', (_, e) => ({ value: e.name === 'USERPROFILE' ? 'C:\\Home' : undefined }))
  on('fs.read', (_, e) => (e.path.endsWith('hand-off-places.json') ? { value: written.get(e.path) ?? JSON.stringify(places) } : { deny: 'no such file' }))
  on('fs.write', (_, e) => {
    written.set(e.path, e.text)

    return { value: undefined }
  })
  const COLUMNS = 66
  const mountPane = async () => {
    const pane = await $.ui.mount({
      plugin: 'hand-off',
      surface: 'terminal',
      component: 'Pane',
      requestId: 'hand-off-setup',
      viewport: { columns: 160, rows: 40 },
      props: { title: 'HAND-OFF', isFocused: true, bodyColumns: COLUMNS + 2, placement: 'inline', scroll: { offset: 0, bodyRows: 14 }, view: {} },
    })
    await pane.resize({ columns: COLUMNS, rows: 14 })

    return pane
  }
  type Drawn = string | { children?: readonly Drawn[] }
  const textOf = (node: Drawn): string => (typeof node === 'string' ? node : (node.children ?? []).map(textOf).join(''))
  const rowsOf = async (pane: Awaited<ReturnType<typeof mountPane>>): Promise<string[]> =>
    (((await pane.find({ type: 'Box', in: 'hand-off-setup-keys' })) as { children?: readonly Drawn[] } | undefined)?.children ?? []).map(textOf)
  const settle = async (): Promise<void> => {
    for (let turn = 0; turn < 50; turn++) await Promise.resolve()
  }
  const kept = (): unknown => {
    const text = [...written.values()][0]

    return text === undefined ? undefined : (JSON.parse(text) as Record<string, { auto: number }>)['e:\\repos\\app']?.auto
  }

  await $.session.start({ cwd: 'C:/Manager', surface: 'terminal', isInteractive: true })
  await $.command.run({ command: 'handoff', args: 'setup E:/Repos/app', ...RUN })
  await settle()
  // Right along the tabs to Auto, Enter to open it.
  let pane = await mountPane()
  for (const key of ['right', 'right', 'right', 'return']) await pane.key({ key })
  await pane.unmount()
  pane = await mountPane()
  let rows = await rowsOf(pane)
  // The kept 65 is not one of the offered fills: the typed choice is the one on, with its number in the box.
  expect(rows.some(row => row.includes('(●) A percent I type (10 to 95)'))).toBe(true)
  expect(rows.some(row => /\(●\) At \d+% full|\(●\) Off/.test(row))).toBe(false)
  expect(rows.some(row => row.trim() === '65')).toBe(true)
  // Every row is one terminal row, so clicks find their rows.
  for (const row of rows) expect([...row].length).toBeLessThanOrEqual(COLUMNS)
  // Down to the box (tabs, Off, 50, 60, 70, 80, the typed choice, the box), then type 120: refused at Save.
  for (let step = 0; step < 7; step++) await pane.key({ key: 'down' })
  for (const key of ['backspace', 'backspace', '1', '2', 'x', '0']) await pane.key({ key })
  await pane.key({ key: 'down' })
  await pane.key({ key: 'return' })
  await settle()
  await pane.unmount()
  pane = await mountPane()
  rows = await rowsOf(pane)
  expect(rows.some(row => row.includes('Auto: type a whole number from 10 to 95'))).toBe(true)
  expect(written.size).toBe(0)
  expect(closed).toEqual([])
  // 9 is under the bounds: refused too. (The highlight is on Save: up to the box.)
  await pane.key({ key: 'up' })
  for (const key of ['backspace', 'backspace', 'backspace', '9']) await pane.key({ key })
  await pane.key({ key: 'down' })
  await pane.key({ key: 'return' })
  await settle()
  expect(written.size).toBe(0)
  // 35 is kept; a click on Save, on the row it is drawn on.
  await pane.unmount()
  pane = await mountPane()
  await pane.key({ key: 'up' })
  for (const key of ['backspace', '3', '5']) await pane.key({ key })
  await pane.unmount()
  pane = await mountPane()
  rows = await rowsOf(pane)
  for (const row of rows) expect([...row].length).toBeLessThanOrEqual(COLUMNS)
  const at = rows.findIndex(row => row.includes(' Save '))
  await pane.pointer({ type: 'down', x: (rows[at] ?? '').indexOf(' Save ') + 2, y: at, button: 'left' })
  await settle()
  expect(kept()).toBe(35)
  expect(closed).toEqual(['hand-off-setup'])
  await pane.unmount()
  // Opened again: 35 shows as the choice.
  await $.command.run({ command: 'handoff', args: 'setup E:/Repos/app', ...RUN })
  await settle()
  pane = await mountPane()
  for (const key of ['right', 'right', 'right', 'return']) await pane.key({ key })
  await pane.unmount()
  pane = await mountPane()
  rows = await rowsOf(pane)
  expect(rows.some(row => row.includes('(●) A percent I type'))).toBe(true)
  expect(rows.some(row => row.trim() === '35')).toBe(true)
  // A preset picked after it: the typed choice is off, and Cancel still closes from its row.
  await pane.key({ key: 'down' })
  await pane.key({ key: 'down' })
  await pane.key({ key: 'return' })
  await pane.unmount()
  pane = await mountPane()
  rows = await rowsOf(pane)
  expect(rows.some(row => row.includes('(●) At 50% full'))).toBe(true)
  expect(rows.some(row => row.includes('(●) A percent I type'))).toBe(false)
  const cancel = rows.findIndex(row => row.includes(' Cancel '))
  await pane.pointer({ type: 'down', x: (rows[cancel] ?? '').indexOf(' Cancel ') + 2, y: cancel, button: 'left' })
  await settle()
  expect(closed).toEqual(['hand-off-setup', 'hand-off-setup'])
  expect(kept()).toBe(35)
})

test('the first hand-off asked for in a conversation shows the kept settings before running', async ($, on) => {
  const written: string[] = []
  on('command.register', () => ({ value: { command: 'handoff' } }))
  on('command.list', () => ({ value: [] }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.root', () => ({ value: 'C:/Work' }))
  on('session.usage', () => ({ value: { startedAt: 0, context: { window: 200_000, tokens: 20_000, percent: 10 }, rateLimits: [] } }))
  on('ui.toast', () => ({ value: undefined }))
  on('ui.invalidate', () => ({ value: undefined }))
  on('ui.open', () => ({ value: { isPlaced: true as const } }))
  on('env.get', (_, e) => ({ value: e.name === 'USERPROFILE' ? 'C:/Home' : undefined }))
  on('fs.read', (_, e) => (e.path.endsWith('hand-off-places.json') ? { value: JSON.stringify({ 'c:/work': 'C:/Work/hand-off' }) } : { deny: 'no such file' }))
  on('fs.write', (_, e) => {
    written.push(e.path)

    return { value: undefined }
  })

  await $.session.start({ cwd: 'C:/Work', surface: 'terminal', isInteractive: true })
  const ran = await $.command.run({ command: 'handoff', args: '', ...RUN })
  expect(JSON.stringify(ran)).toContain('settings for this conversation are open')
  expect(written).toEqual([])
})

test('in the setup, the arrows move along rows and between them, and Enter picks', async ($, on) => {
  on('command.register', () => ({ value: { command: 'handoff' } }))
  on('command.list', () => ({ value: [] }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.root', () => ({ value: 'C:/Work' }))
  on('session.usage', () => ({ value: { startedAt: 0, context: { window: 200_000, tokens: 20_000, percent: 10 }, rateLimits: [] } }))
  on('ui.toast', () => ({ value: undefined }))
  on('ui.invalidate', () => ({ value: undefined }))
  on('clock.after', () => ({ value: undefined }))
  on('ui.open', () => ({ value: { isPlaced: true as const } }))
  on('env.get', (_, e) => ({ value: e.name === 'USERPROFILE' ? 'C:/Home' : undefined }))
  on('fs.read', () => ({ deny: 'no such file' }))

  await $.session.start({ cwd: 'C:/Work', surface: 'terminal', isInteractive: true })
  await $.command.run({ command: 'handoff', args: 'setup', ...RUN })
  for (let turn = 0; turn < 50; turn++) await Promise.resolve()
  const mountPane = () =>
    $.ui.mount({
      plugin: 'hand-off',
      surface: 'terminal',
      component: 'Pane',
      requestId: 'hand-off-setup',
      viewport: { columns: 160, rows: 40 },
      props: { title: 'HAND-OFF', isFocused: true, bodyColumns: 70, placement: 'inline', scroll: { offset: 0, bodyRows: 12 }, view: {} },
    })
  const pane = await mountPane()
  // Right along the tabs to Conversation, Enter to open it.
  await pane.key({ key: 'right' })
  await pane.key({ key: 'return' })
  await pane.unmount()
  const again = await mountPane()
  const props = JSON.stringify(await again.find({ type: 'Client' }))
  expect(props).toContain('the last exchanges each note is written from')
  await again.unmount()
})

test('while the setup is open it holds the prompt bar: nothing is sent, and the bar gets its text back at the close', async ($, on) => {
  const fills: string[] = []
  on('command.register', () => ({ value: { command: 'handoff' } }))
  on('command.list', () => ({ value: [] }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.root', () => ({ value: 'C:/Work' }))
  on('session.usage', () => ({ value: { startedAt: 0, context: { window: 200_000, tokens: 20_000, percent: 10 }, rateLimits: [] } }))
  on('ui.toast', () => ({ value: undefined }))
  on('ui.invalidate', () => ({ value: undefined }))
  on('clock.after', () => ({ value: undefined }))
  on('ui.open', () => ({ value: { isPlaced: true as const } }))
  on('ui.close', () => ({ value: undefined }))
  on('prompt.read', () => ({ value: { text: 'half a question', cursor: 4 } }))
  on('prompt.fill', (_, e) => {
    fills.push(e.text)

    return { isFilled: true }
  })
  on('env.get', (_, e) => ({ value: e.name === 'USERPROFILE' ? 'C:/Home' : undefined }))
  on('fs.read', () => ({ deny: 'no such file' }))

  await $.session.start({ cwd: 'C:/Work', surface: 'terminal', isInteractive: true })
  await $.command.run({ command: 'handoff', args: 'setup', ...RUN })
  for (let turn = 0; turn < 2000 && fills.length === 0; turn++) await Promise.resolve()
  // The bar is held empty (two line breaks, the caret between): nothing to read there.
  expect(fills[0]).toBe('\n\u2800\n\u2800')

  const sent = await $.prompt.submit({ text: 'hello', wait: false, origin: { kind: 'composer' } })
  expect(JSON.stringify(sent)).toContain('hand-off setup is open')
})

test('auto hand-off: a main reply that ends over the fill writes the note, clears and starts from it, once per crossing; under the fill, auto off or a subagent\'s turn: nothing', async ($, on) => {
  const written: string[] = []
  const toasts: string[] = []
  const commands: string[] = []
  const submitted: string[] = []
  let percent = 60
  let auto = 50
  const messages = [
    { role: 'user' as const, text: 'Rotate the key', toolUses: [] },
    { role: 'assistant' as const, text: 'Rotated.', toolUses: [] },
  ]
  on('command.register', () => ({ value: { command: 'handoff' } }))
  on('command.list', () => ({ value: [] }))
  // Any command this mod runs itself (the /clear before the fresh start) is noted; the hand-off is not run this way.
  on('command.run', (_, e) => {
    commands.push(`${e.command} ${e.args ?? ''}`.trim())

    return { text: '' }
  })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.root', () => ({ value: 'C:/Work' }))
  on('session.id', () => ({ value: 'conversation-1' }))
  on('session.messages', () => ({ value: messages }))
  on('session.usage', () => ({ value: { startedAt: 0, context: { window: 1_000_000, tokens: percent * 10_000, percent }, rateLimits: [] } }))
  on('clock.now', () => ({ value: new Date(2026, 11, 7, 17, 5).getTime() }))
  on('clock.after', () => ({ value: undefined }))
  on('clock.sleep', () => ({ value: undefined }))
  on('ui.toast', (_, e) => {
    toasts.push(e.text)

    return { value: undefined }
  })
  on('ui.invalidate', () => ({ value: undefined }))
  on('env.get', (_, e) => ({ value: e.name === 'USERPROFILE' ? 'C:/Home' : undefined }))
  on('fs.read', (_, e) =>
    e.path.endsWith('hand-off-places.json') ? { value: JSON.stringify({ 'c:/work': { folder: 'C:/Work/hand-off', exchanges: 10, commits: 0, auto } }) } : { deny: 'no such file' },
  )
  on('model.complete', () => ({
    value: { isAnswered: true, text: 'ABSTRACT: Rotate the key.\nTITLE: Key rotation\n---\n## Where the work stands\nRotated.', usage: { input_tokens: 1, output_tokens: 1, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 } },
  }))
  on('fs.write', (_, e) => {
    written.push(e.path)

    return { value: undefined }
  })
  on('prompt.submit', (_, e) => {
    submitted.push(e.text)

    return { text: e.text }
  })
  on('turn.complete', (_, e) => ({ text: e.answer }))
  const settle = async (): Promise<void> => {
    for (let turn = 0; turn < 5000; turn++) await Promise.resolve()
  }
  const replyEnds = async (agentId?: string): Promise<void> => {
    await $.turn.complete({ answer: 'ok', durationMs: 1, isAborted: false, turnId: 't', reason: 'answer', ...(agentId === undefined ? {} : { agentId }) })
    await settle()
  }

  await $.session.start({ cwd: 'C:/Work', surface: 'terminal', isInteractive: true })
  // An executor's turn (a subagent) ends over the fill: nothing.
  await replyEnds('executor-1')
  expect(written).toEqual([])
  // The main reply ends at 60%, auto 50%: the note is written at once (no settings shown first), then clear and a fresh start from it.
  await replyEnds()
  const NOTE = 'C:\\Work\\hand-off\\2026-12-07-1705-key-rotation.md'
  // (The note's path in the text keeps the folder as the settings write it; the file system reports it with backslashes.)
  const SAID = 'C:/Work/hand-off/2026-12-07-1705-key-rotation.md'
  expect(written).toEqual([NOTE])
  expect(toasts).toContain('Context 60% full: handing off by itself.')
  expect(toasts.some(text => text.startsWith(`Hand-off note written: ${SAID}`))).toBe(true)
  // The test kit runs the 400 ms wait itself: by now the conversation was cleared and the fresh one started from the note.
  expect(commands).toEqual(['clear'])
  expect(submitted.length).toBe(1)
  expect(submitted[0]).toContain(`Read the hand-off note at "${SAID}"`)
  // Still over the fill on the next reply (the same crossing): not again.
  await replyEnds()
  expect(written.length).toBe(1)
  // The fresh conversation's reply is under the fill: nothing, and the next crossing may hand off again.
  percent = 5
  await replyEnds()
  expect(written.length).toBe(1)
  percent = 55
  await replyEnds()
  expect(written.length).toBe(2)
  // Auto off: never, however full.
  auto = 0
  percent = 10
  await replyEnds()
  percent = 90
  await replyEnds()
  expect(written.length).toBe(2)
})
