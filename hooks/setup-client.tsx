import type { ClientKeyEvent, ClientModule, ClientPointerEvent } from 'claude-code'

// The hand-off setup, drawn by its own surface module. It holds no state of
// its own: the hooks module keeps where the highlight is (`cursor`) and what
// is typed, and draws this again. Keys pressed while this has the focus (after
// a click) and clicks are posted to the hooks module, which handles them as it
// handles the keys it takes from the prompt bar while the setup is open.

/** One control of a row: what it is called by the hooks module, its words, whether it is the one chosen. */
export type SetupItem = { id: string; label: string; isOn?: boolean }
/** One row of the setup. */
export type SetupLine =
  | { kind: 'text'; text: string; isDim?: boolean; isBold?: boolean; color?: string }
  | { kind: 'items'; items: SetupItem[]; lead?: number; note?: string }
  | { kind: 'input'; id: string; value: string; placeholder: string; lead?: number }
export type SetupProps = {
  lines: SetupLine[]
  /** The highlight: which row of controls (counted among those rows alone) and which control in it. */
  cursor: { stop: number; col: number }
  accent: string
  ink: string
}

/** What the instance posts to the hooks module. */
export type SetupPost = { key: string; ctrl?: boolean; meta?: boolean } | { pick: { stop: number; col: number } }

const widthOf = (text: string): number => [...text].length
const cut = (text: string, room: number): string => ([...text].length <= room ? text : `${[...text].slice(0, Math.max(0, room - 1)).join('')}…`)
/** As `cut`, keeping the end: a path's last folders say more than its first. */
const cutStart = (text: string, room: number): string => {
  const bare = text.startsWith('…') ? text.slice(1) : text

  return [...text].length <= room ? text : `…${[...bare].slice(Math.max(0, [...bare].length - Math.max(0, room - 1))).join('')}`
}

const Setup: ClientModule<SetupProps> = (props, surface) => {
  const { Box, Text } = surface.elements
  const lines = props.lines
  const stops = lines.flatMap((line, at) => (line.kind === 'text' ? [] : [at]))
  const lineAt = stops[Math.min(props.cursor.stop, Math.max(0, stops.length - 1))] ?? -1
  const room = Math.max(10, surface.columns || 70)

  surface.onKey((key: ClientKeyEvent) => surface.post({ key: key.key, ...(key.ctrl ? { ctrl: true } : {}), ...(key.meta ? { meta: true } : {}) }))
  // A click picks the control under it (the hooks module presses it).
  surface.onPointer((event: ClientPointerEvent) => {
    if (event.type !== 'down' || (event.button !== undefined && event.button !== 'left')) return
    const line = lines[event.y]
    const stop = stops.indexOf(event.y)
    if (line === undefined || stop < 0) return
    if (line.kind !== 'items') {
      surface.post({ pick: { stop, col: 0 } })

      return
    }
    let x = line.lead ?? 0
    for (let at = 0; at < line.items.length; at++) {
      const width = widthOf(` ${line.items[at]?.label ?? ''} `)
      if (event.x >= x && event.x < x + width) {
        surface.post({ pick: { stop, col: at } })

        return
      }
      x += width + 2
    }
  })

  return (
    <Box flexDirection="column">
      {lines.map((line, at) => {
        if (line.kind === 'text') {
          const shown = cut(line.text, room)

          return (
            <Text key={`l${at}`} color={line.color} dimColor={line.isDim} weight={line.isBold ? 'bold' : undefined}>
              {shown === '' ? ' ' : shown}
            </Text>
          )
        }
        const isHere = at === lineAt
        if (line.kind === 'input') {
          // One terminal row, whatever is typed: a row that wrapped would move every row under it down, away from where a click looks for it.
          const fieldRoom = Math.max(4, room - (line.lead ?? 0) - 3)
          const field = line.value === '' && !isHere ? ` ${cut(line.placeholder, fieldRoom)} ` : ` ${cutStart(line.value, fieldRoom)}${isHere ? '_' : ''} `

          return (
            <Text key={`l${at}`}>
              <Text>{' '.repeat(line.lead ?? 0)}</Text>
              <Text backgroundColor={isHere ? props.accent : undefined} color={isHere ? props.ink : undefined} dimColor={!isHere && line.value === ''}>
                {field}
              </Text>
            </Text>
          )
        }
        const col = Math.min(props.cursor.col, line.items.length - 1)
        let used = line.lead ?? 0
        // The note takes what the row's controls leave, and no more: each row is one terminal row, so a
        // click's row is the control's row (a wrapped row moved all rows under it, and clicks there missed).
        const itemsWidth = line.items.reduce((sum, item, nth) => sum + widthOf(` ${item.label} `) + (nth === 0 ? 0 : 2), 0)
        const noteRoom = room - used - itemsWidth - 2
        const note = line.note === undefined || line.note === '' || noteRoom < 4 ? '' : `  ${cutStart(line.note, noteRoom)}`

        return (
          <Text key={`l${at}`}>
            <Text>{' '.repeat(line.lead ?? 0)}</Text>
            {line.items.flatMap((item, nth) => {
              const isCursor = isHere && nth === col
              const label = ` ${item.label} `
              used += widthOf(label) + (nth === 0 ? 0 : 2)
              const part = (
                <Text
                  key={`i${nth}`}
                  backgroundColor={isCursor ? props.accent : undefined}
                  color={isCursor ? props.ink : item.isOn === true ? props.accent : undefined}
                  weight={item.isOn === true || isCursor ? 'bold' : undefined}
                >
                  {label}
                </Text>
              )

              return nth === 0 ? [part] : [<Text key={`g${nth}`}>{'  '}</Text>, part]
            })}
            <Text dimColor>{note}</Text>
          </Text>
        )
      })}
    </Box>
  )
}

export default Setup
