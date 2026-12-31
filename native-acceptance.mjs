// Interactive Windows smoke test of the built Host, not the DSH composer.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { setTimeout as wait } from 'node:timers/promises'
import { createEditor } from './editor.js'
import { createCudaTextAdapter } from './editors.js'

const cases = {
  clean: [], unsaved: [], saved: ['AB'], continuous: ['AB', 'ABC', ''],
}
const name = process.argv[2] ?? 'clean'
assert.ok(Object.hasOwn(cases, name), 'Choose clean, unsaved, saved or continuous')
const sessionId = randomUUID(), id = randomUUID()
const dispatch = createEditor({
  workspace: () => ({ cwd: process.cwd(), title: `Gate-${name}` }),
  editor: () => createCudaTextAdapter(() => process.argv[3]),
})
const steps = cases[name]
console.log(`只操作 Gate-${name} 专窗。`, {
  clean: '不修改，直接关窗。', unsaved: '追加 B，不保存，直接关窗。',
  saved: '保存 AB，等控制台确认后追加 C，不再保存，直接关窗。',
  continuous: '依次保存 AB、ABC、空正文，每步等控制台确认，最后关闭窗口。',
}[name])
const opened = await dispatch({ op: 'open', sessionId, id, base: 'A', revision: 0 })
assert.equal(opened.state, 'editing')
console.log('BOUND', id)
let count = 0, last = 'A'
for (;;) {
  await wait(250)
  const row = await dispatch({ op: 'status', sessionId })
  assert.equal(row.id, id)
  if (row.state !== 'editing') {
    assert.equal(row.state, 'ready', row.error)
    assert.equal(count, steps.length)
    assert.equal(row.text, last)
    await dispatch({ op: 'ack', sessionId, id })
    assert.equal(await dispatch({ op: 'status', sessionId }), null)
    console.log('PASS Host + CudaText:', name, JSON.stringify(last))
    break
  }
  if (row.text !== undefined && row.text !== last) {
    assert.equal(row.text, steps[count++])
    last = row.text
    console.log('SAVED', JSON.stringify(last))
  }
}
