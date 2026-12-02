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
  on('session.cwd', () => ({ value: 'C:\\Work' }))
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
    if (args.startsWith('rev-parse')) stdout = 'true'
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

  await $.session.start({ cwd: 'C:\\Work', surface: 'terminal', isInteractive: true })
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

test('the first hand-off in a project asks where the notes go, and writes nothing yet', async ($, on) => {
  const written: string[] = []
  on('command.register', () => ({ value: { command: 'handoff' } }))
  on('command.list', () => ({ value: [] }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.cwd', () => ({ value: 'C:\\Work' }))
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
  expect(JSON.stringify(ran)).toContain('Where should hand-off notes be kept')
  expect(written).toEqual([])

  const band = await $.ui.mount({ plugin: 'hand-off', surface: 'terminal', component: 'AbovePrompt', viewport: { columns: 160, rows: 40 }, props: BAND })
  expect(await band.find({ type: 'Button', text: /Add folder here/ })).toBeDefined()
  expect(await band.find({ type: 'Button', text: /Choose folder/ })).toBeDefined()
  await band.unmount()
})
