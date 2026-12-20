import test from 'node:test'
import assert from 'node:assert/strict'
import {morph} from '../../src/character/morph.js'

const f = Math.fround
const F = a => new Float32Array(a)
const U = a => new Uint32Array(a)

test('empty rows copy rest and terms round to fp32 per multiply and add', () => {
  const rest = F([1, 2, 3, 4, 5, 6, 7, 8, 9])
  const vectors = F([3, -1, 0.5, 1.1, 1.3, 1.7])
  const knobs = F([0.1, 0.3])
  const out = morph(rest, U([0, 0, 2, 2]), U([1, 0]), vectors, knobs)
  const mid = [0, 1, 2].map(c => f(rest[3 + c] + f(f(knobs[1] * vectors[c]) + f(knobs[0] * vectors[3 + c]))))
  assert.ok(out instanceof Float32Array)
  assert.deepEqual([...out], [1, 2, 3, ...mid, 7, 8, 9])
})

test('sums in provided order with rest added once at end', () => {
  const run = xs => [...morph(F([1, 0, 0]), U([0, 3]), U([0, 0, 0]), F(xs.flatMap(x => [x, 0, 0])), F([1]))]
  assert.deepEqual(run([2 ** 24, 1, -(2 ** 24)]), [1, 0, 0])
  assert.deepEqual(run([2 ** 24, -(2 ** 24), 1]), [2, 0, 0])
  assert.deepEqual(run([-(2 ** 24), 1, 2 ** 24]), [2, 0, 0])
})

test('reuses destination scratch and leaves rest untouched', () => {
  const rest = F([1, 2, 3])
  const snapshot = F(rest)
  const dest = F([NaN, NaN, NaN])
  const args = [rest, U([0, 1]), U([0]), F([1, 1, 1])]
  assert.equal(morph(...args, F([2]), dest), dest)
  assert.deepEqual([...dest], [3, 4, 5])
  assert.equal(morph(...args, F([0.5]), dest), dest)
  assert.deepEqual([...dest], [1.5, 2.5, 3.5])
  assert.deepEqual([...morph(rest, U([0, 0]), U([]), F([]), F([]), dest)], [1, 2, 3])
  assert.deepEqual(rest, snapshot)
})
