import test from 'node:test'
import assert from 'node:assert/strict'
import {normals,topology} from '../../src/math/mesh.js'
import {createPressure} from '../../src/dynamics/pressure.js'

// One triangle faces the support. The other is close but faces away.
function sample(axis,sign=1,level=0){
  function vertex(x,z){
    const v=[]
    v[axis]=level;v[(axis+1)%3]=x;v[(axis+2)%3]=-sign*z
    return v
  }
  const face=[...vertex(0,0),...vertex(.09,0),...vertex(0,.13)]
  const anchor=Float32Array.from([...face,...face])
  const triangles=[0,1,2,3,5,4]
  const body={anchor,triangles,topology:topology(6,triangles)}
  const solve=createPressure(body,{zone:Array(6).fill('arms')},{feet:[]},{})
  const tool={point:vertex(0,0),inward:[0,0,0],mode:'wall',offset:4,radius:100}
  tool.inward[axis]=sign
  return function run(shift=0,edit={},strength=1){
    const positions=anchor.slice(),pressure=new Float32Array(6)
    for(let i=axis;i<positions.length;i+=3)positions[i]+=sign*shift
    const initial=positions.slice(),frame={positions,normals:normals(positions,triangles)}
    const supportPlane=edit&&{...tool,...edit}
    solve(frame,{supportPlane},()=>strength,pressure)
    assert.deepEqual(frame.normals,normals(positions,triangles))
    assert.equal(frame.refinement,undefined)
    const mm=i=>sign*1000*(positions[3*i+axis]-initial[3*i+axis])
    return {mm,positions,pressure,initial}
  }
}
const near=(a,b)=>assert.ok(Math.abs(a-b)<.001,`${a} vs ${b} mm`)

test('a fixed table releases on lift, falls off at the rim and never pushes the back',()=>{
  const run=sample(1,1,.8),table={mode:'level'}
  const a=run(0,table)
  near(a.mm(0),4)
  assert.ok(a.mm(1)>0&&a.mm(1)<4)
  assert.equal(a.mm(2),0)
  assert.deepEqual(a.positions.slice(9),a.initial.slice(9))
  near(a.pressure[0],.5)
  near(run(.003,table).mm(0),1)
  assert.ok(run(.01,table).pressure.every(x=>x===0))
  assert.deepEqual(run(0,table).positions,a.positions)
})

test('absolute floor, either face of a wall and a picked tangent',()=>{
  near(sample(1,1,-.003)(0,{mode:'floor'}).mm(0),3)
  for(const axis of [0,2])for(const side of [-1,1]){
    const run=sample(axis,side,.25)
    near(run().mm(0),4)
    const inward=[0,.6,0]
    inward[axis]=.8*side
    const tilted=run(0,{mode:'tangent',inward})
    near(tilted.mm(0),3.2)
    near(tilted.positions[1]*1000,2.4)
    near(run(-.008).mm(0),8)
    near(run(0,{},.25).mm(0),2)
    for(const result of [run(-.05),run(0,null),run(0,{},0)]){
      assert.deepEqual(result.positions,result.initial)
      assert.ok(result.pressure.every(x=>x===0))
    }
  }
})
