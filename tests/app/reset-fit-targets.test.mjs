import {test} from 'node:test'
import assert from 'node:assert/strict'
import {restoreTab,resetPoint} from '../../src/app/reset.js'
import {estimated,pinned} from '../../src/app/fit-targets.js'

test('Body restores Auto and pinned measurements even if their numeric values did not change',()=>{
  const saved={targets:{17:30,21:10},fitTargets:{17:30},attachments:{},look:{},pose:'a'}
  const base=resetPoint(saved).state
  const current={...structuredClone(saved),fitTargets:{21:10},pose:'relaxed'}
  restoreTab(current,base,'Body','Params')
  assert(estimated(current,17))
  assert(pinned(current,21))
  assert.equal(current.pose,'relaxed')
  current.fitTargets[17]=31
  assert.equal(base.fitTargets[17],30)
  delete base.fitTargets
  restoreTab(current,base,'Body','Params')
  assert(pinned(current,17))
  assert(pinned(current,21))
  assert.equal(current.fitTargets,undefined)
})
