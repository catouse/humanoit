import test from 'node:test'
import assert from 'node:assert/strict'
import {connect,recoverParents,subdivide} from '../../scripts/character-runtime/topology.mjs'
import {midpointCandidates} from '../../scripts/character-runtime/midpoints.mjs'

const square=[0,0, 1,0, 1,1, 0,1, .5,0, 1,.5, .5,1, 0,.5, .5,.5]

test('recognizes the three runs in each region despite rounding',()=>{
  const uv=new Float32Array([...square,...square.map(x=>x*.7+2.71)])
  uv[9]+=1e-6
  const baseIndex=Uint32Array.from({length:18},(_,i)=>i)
  const p=recoverParents({uv,baseIndex},9)
  assert.deepEqual(p,[
    {center:8,corners:[0,1,2,3],mids:[4,5,6,7]},
    {center:17,corners:[9,10,11,12],mids:[13,14,15,16]}
  ])
  assert.deepEqual([...subdivide(p).slice(0,16)],[0,4,8,7, 4,1,5,8, 8,5,2,6, 7,8,6,3])
  assert.deepEqual([...subdivide(p,new Uint8Array([1,3])).slice(16,20)],[12,16,17,15])
  assert.throws(()=>subdivide(p,new Uint8Array()),/order length/)
})

test('subdivides triangular parents and rejects a fourth starting corner',()=>{
  const uv=[0,0, 2,0, 0,2, 1,0, 1,1, 0,1, 2/3,2/3]
  const p=connect(uv,[0,2,1],[3,4,5],[6])
  assert.deepEqual([...subdivide(p)],[0,3,6,5, 1,4,6,3, 2,5,6,4])
  assert.throws(()=>subdivide(p,[3]),/starting corner/)
})

test('prefers local edges when several pairs have the same midpoint',()=>{
  const pairs=midpointCandidates([-4,0, 4,0, 1,0, -1,0, 0,0],[0,1,2,3],[4],4,1e-6)
  assert.deepEqual(pairs.get(4).map(p=>p.sort()),[[2,3],[0,1]])
})

test('fails on broken or ambiguous UV layout instead of guessing a patch',()=>{
  const run=uv=>connect(uv,[0,1,2,3],[4,5,6,7],[8])
  const a=square.slice()
  a[8]+=.01
  assert.throws(()=>run(a),/midpoint/)
  assert.throws(()=>run([...square.slice(0,16),.51,.5]),/No polygon/)
  assert.throws(()=>connect([...square,.5,.5],[0,1,2,3],[4,5,6,7],[8,9]),/Ambiguous/)
})
