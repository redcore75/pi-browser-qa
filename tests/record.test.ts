import test from 'node:test'
import assert from 'node:assert/strict'
import { unmarkTab } from '../extensions/tab-mark.ts'
import { fixture, running, events, scripts, pausedForLogin } from './fixtures/extension.ts'

test('pass/fail need a reference from this run; blocked needs only a reason', async () => {
  const { f, obs } = await running()
  try {
    assert.match(
      f.text(await f.tool('browser_qa_record', { op: 'case', id: 'Q1', result: 'pass', evidence: '화면에서 확인함' })),
      /QA record error/,
    )
    assert.equal(f.store.load()?.cases[0].result, 'pending')
    await f.tool('browser_qa_record', { op: 'case', id: 'Q1', result: 'pass', evidence: obs, actual: '첫 화면 표시' })
    await f.tool('browser_qa_record', { op: 'case', id: 'Q1', result: 'fail', evidence: obs })
    await f.tool('browser_qa_record', { op: 'case', id: 'Q2', result: 'blocked', evidence: '로그인 필요' })
    const s = f.store.load()!
    assert.equal(s.cases[0].result, 'fail')
    assert.equal(s.cases[1].result, 'blocked')
    const changes = events(f).filter((e) => e.kind === 'case')
    assert.deepEqual(
      changes.map((e) => [e.id, e.from, e.to]),
      [
        ['Q1', 'pending', 'pass'],
        ['Q1', 'pass', 'fail'],
        ['Q2', 'pending', 'blocked'],
      ],
    )
    assert.equal(changes[0].actual, '첫 화면 표시')
  } finally {
    f.cleanup()
  }
})
test('screenshot path counts as a reference', async () => {
  const f = fixture()
  try {
    f.ctx.executeTool = ((orig) => async (n: string, a: any) =>
      n === 'browser_screenshot'
        ? {
            isError: false,
            result: { details: {}, content: [{ type: 'image', mimeType: 'image/jpeg', data: 'AAAA' }] },
          }
        : orig(n, a))(f.ctx.executeTool)
    await f.command('bqa-setup', 'https://game.test/')
    await f.command('bqa-start')
    await f.tool('browser_qa_page', { op: 'open' })
    const shot = f.text(await f.tool('browser_qa_page', { op: 'screenshot' })).match(/screenshots\/\S+/)![0]
    await f.tool('browser_qa_record', { op: 'case', id: 'Q1', result: 'pass', evidence: shot })
    assert.equal(f.store.load()?.cases[0].result, 'pass')
  } finally {
    f.cleanup()
  }
})
test('bugs need a reference, duplicates are refused, repro counts confirmations', async () => {
  const { f, obs } = await running()
  try {
    const bug = {
      op: 'bug',
      title: '보상 미지급',
      severity: 'high',
      steps: '수령 클릭',
      expected: '지급',
      actual: '없음',
    }
    assert.match(f.text(await f.tool('browser_qa_record', { ...bug, evidence: '봤음' })), /QA record error/)
    await f.tool('browser_qa_record', { ...bug, evidence: obs })
    assert.match(f.text(await f.tool('browser_qa_record', { ...bug, title: ' 보상  미지급 ', evidence: obs })), /B1/)
    assert.equal(f.store.load()?.bugs.length, 1)
    assert.match(
      f.text(await f.tool('browser_qa_record', { op: 'repro', id: 'B1', evidence: '다시 봄' })),
      /QA record error/,
    )
    await f.tool('browser_qa_record', { op: 'repro', id: 'B1', evidence: obs })
    assert.equal(f.store.load()?.bugs[0].reproduced, 1)
  } finally {
    f.cleanup()
  }
})
test('recording the last pending item unmarks the tab', async () => {
  const { f } = await running()
  try {
    const seen = scripts(f)
    const ids = f.store.load()!.cases.map((c) => c.id)
    for (const id of ids) {
      assert.deepEqual(seen, [])
      await f.tool('browser_qa_record', { op: 'case', id, result: 'skipped', evidence: 'x' })
    }
    assert.deepEqual(seen, [unmarkTab])
  } finally {
    f.cleanup()
  }
})
test('a pause keeps the tab marked and tells the model how to continue', async () => {
  const { f, seen, out } = await pausedForLogin()
  try {
    assert.equal(f.store.load()?.status, 'paused')
    assert.deepEqual(seen, [])
    assert.match(out, /browser_qa_resume/)
  } finally {
    f.cleanup()
  }
})
