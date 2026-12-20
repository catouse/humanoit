import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readArray} from '../../src/character/arrays.js'

const bytesOf = (typed) => new Uint8Array(typed.buffer)

test('reads aligned arrays with matching types', () => {
  const f = readArray(bytesOf(new Float32Array([1.5, -2, 3.25])), ['f4', 0, 3])
  assert.ok(f instanceof Float32Array)
  assert.deepEqual([...f], [1.5, -2, 3.25])
  const u = readArray(bytesOf(new Uint32Array([7, 4000000000])), ['u4', 4, 1])
  assert.ok(u instanceof Uint32Array)
  assert.deepEqual([...u], [4000000000])
  const i = readArray(bytesOf(new Int16Array([-5, 9])), ['i2', 0, 2])
  assert.ok(i instanceof Int16Array)
  assert.deepEqual([...i], [-5, 9])
  const h = readArray(bytesOf(new Uint16Array([65535])), ['u2', 0, 1])
  assert.ok(h instanceof Uint16Array)
  assert.deepEqual([...h], [65535])
  const b = readArray(new Uint8Array([1, 2, 3]), ['u1', 1, 2])
  assert.ok(b instanceof Uint8Array)
  assert.deepEqual([...b], [2, 3])
})

test('copies unaligned regions and honours slice offsets', () => {
  const buf = new Uint8Array(12)
  const view = new DataView(buf.buffer)
  view.setFloat32(1, 2.5, true)
  view.setFloat32(5, -1, true)
  assert.deepEqual([...readArray(buf, ['f4', 1, 2])], [2.5, -1])
  view.setUint16(9, 513, true)
  assert.deepEqual([...readArray(new Uint8Array(buf.buffer, 3, 9), ['u2', 6, 1])], [513])
})

test('allows zero length at end and rejects invalid descriptors', () => {
  const bytes = new Uint8Array(8)
  const empty = readArray(bytes, ['f4', 8, 0])
  assert.ok(empty instanceof Float32Array)
  assert.equal(empty.length, 0)
  const bad = [['x4', 0, 1], ['constructor', 0, 1], ['__proto__', 0, 1], ['u1', -1, 1], ['u1', 0.5, 1], ['u1', 0, -1], ['u1', 0, 1.5], ['u1', 0], ['u1', 0, 1, 0], [], ['f4', 0, 3], ['u1', 8, 1], ['u2', 7, 1]]
  for (const d of bad) assert.throws(() => readArray(bytes, d), undefined, JSON.stringify(d))
})
