import { randomUUID } from 'node:crypto'
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { clean, normalize, type State } from './core.ts'
import { reportText } from './report.ts'

/** 실행 기록을 .browser-qa 폴더에 저장하고 읽는다. */
export class Store {
  public root: string
  constructor(root: string) {
    this.root = root
  }
  get pointer() {
    return join(this.root, 'current.json')
  }
  dir(s: State) {
    if (!/^[0-9a-f-]{36}$/.test(s.id)) throw Error('Invalid run id')
    return join(this.root, 'runs', s.id)
  }
  load(): State | null {
    if (!existsSync(this.pointer)) return null
    const id = JSON.parse(readFileSync(this.pointer, 'utf8')).id
    if (typeof id !== 'string' || !/^[0-9a-f-]{36}$/.test(id)) throw Error('Invalid run id')
    return normalize(JSON.parse(readFileSync(join(this.root, 'runs', id, 'state.json'), 'utf8')))
  }
  atomic(path: string, data: unknown) {
    const tmp = path + '.' + randomUUID() + '.tmp'
    writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n', { mode: 0o600 })
    renameSync(tmp, path)
  }
  save(s: State, select = false) {
    s.updatedAt = new Date().toISOString()
    mkdirSync(this.dir(s), { recursive: true, mode: 0o700 })
    this.atomic(join(this.dir(s), 'state.json'), s)
    if (select) this.atomic(this.pointer, { id: s.id })
  }
  event(s: State, kind: string, data: Record<string, unknown> = {}) {
    mkdirSync(this.dir(s), { recursive: true, mode: 0o700 })
    appendFileSync(
      join(this.dir(s), 'events.jsonl'),
      JSON.stringify({ at: new Date().toISOString(), kind, ...data }) + '\n',
      { mode: 0o600 },
    )
  }
  signal(s: State, kind: string, value: string) {
    value = clean(value, 200)
    const old = s.signals.find((x) => x.kind === kind && x.value === value)
    if (old) old.count++
    else if (s.signals.length < 100) s.signals.push({ kind, value, count: 1 })
  }
  report(s: State) {
    const p = join(this.dir(s), 'report.md')
    writeFileSync(p, reportText(s), { mode: 0o600 })
    return p
  }
}
