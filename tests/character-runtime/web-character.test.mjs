import test from 'node:test'
import assert from 'node:assert/strict'
import {characterRegions} from '../../src/character/regions.js'
import {expressionNames,bindExpressions} from '../../src/character/expressions.js'
import {blendFields} from '../../src/epic/regions.js'

test('each vertex is partitioned by local deformation and each joint has one owner',()=>{
  const b={rawNames:['local_bicep_l_0','local_bicep_r_0','local_joint_upperarm_l_0','local_joint_upperarm_r_0'],
    shapeCount:2,vertexCount:3,base:[1,0,0, 0,0,0, -1,0,0],jointNames:['arm_l','arm_r'],
    basisOffsets:[0,1,3,4],basisIds:[0,0,1,1],basis:[1,0,0, 3,0,0, 0,1,0, 0,0,2],
    jointBasis:[1,0,0,0,0,0,0,1,0,0,0,0]}
  const masks=characterRegions(b)
  assert.deepEqual(masks.table.bicep_l.joints,[0])
  assert.deepEqual(masks.table.bicep_r.joints,[1])
  assert.deepEqual([...masks.weights],[1,.75,.25,1])
  const input=v=>({v:new Float32Array(9).fill(v),j:new Float32Array(6).fill(v),seam:[],scale:1})
  const apply=regions=>blendFields(masks,{raw:[0,0,0,0]},input(0),[
    {file:{raw:[1,1,1,1]},offset:input(1),alpha:1}
  ],{regions},'Both')
  const left=apply(['bicep_l'])
  assert.deepEqual([...left.raw],[1,0,1,0])
  assert.deepEqual([...left.j],[1,1,1,0,0,0])
  assert.deepEqual([...left.v],[1,1,1,.75,.75,.75,0,0,0])
  assert.deepEqual([...apply(['bicep_r']).raw],[0,1,0,1])
  assert.ok(apply(masks.keys).v.every(v=>v===1))
})

test('browser expressions keep the expected channels and order for shape archives',()=>{
  const mock=Object.fromEntries(expressionNames.map(name=>[name,[[0,12500]]]))
  const expressions=bindExpressions(['synthetic'],mock)
  assert.equal(expressions[0].channels.synthetic,.125)
  assert.throws(()=>bindExpressions(['synthetic'],{...mock,jawOpen:[[1,5]]}),/Invalid/)
  assert.throws(()=>bindExpressions(['synthetic'],{...mock,jawOpen:[[0,1],[0,2]]}),/Invalid/)
  assert.throws(()=>bindExpressions(['synthetic'],{}),/Incomplete/)
  assert.equal(new Set(expressions.map(p=>p.name)).size,51)
  assert.equal(expressions[0].name,'eyeBlinkLeft')
  assert.equal(expressions[7].name,'eyeBlinkRight')
  assert.equal(expressions[17].name,'jawOpen')
  assert.equal(expressions.at(-1).name,'tongueOut')
  for(const pose of expressions){
    assert.ok(Object.keys(pose.channels).length>0)
    assert.ok(Object.values(pose.channels).every(v=>Number.isFinite(v)&&v>0&&v<=1))
  }
})
