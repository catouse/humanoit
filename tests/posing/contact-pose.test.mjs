import test from 'node:test'
import assert from 'node:assert/strict'
import {capturePosture,copyPosture,contactDelta,fitPosture} from '../../src/posing/contact-pose.js'

const body={jointNames:['spine_03','index_01_l','indextoe_01_l'],triangles:[0,1,2]}
const source={pose:'relaxed',angles:{a:[2,0,1]},translations:{},targets:{0:160},head:{name:'source'},
  digits:{left:{grip:0,handWidth:1},right:{},pinch:30}}
const target={pose:'a',angles:{},targets:{0:174},head:{name:'target'},digits:{left:{grip:80,handWidth:2},right:{}}}
const mesh=(gap=.003)=>({
  positions:new Float32Array([0,1,0,1,1,0,0,2,0,.3,1.2,gap,.1,0,.1]),
  skin:{offsets:[0,1,2,3,4,5],jointIds:[0,0,0,1,2]}
})

test('contacts travel with the recipient surface and retain the signed skin offset',()=>{
  const m=mesh(),clip=capturePosture(body,m,source)
  assert.deepEqual(clip.anchors.map(a=>a.id),['hand_l','foot_l'])
  const pelvis={...body,jointNames:['pelvis',...body.jointNames.slice(1)]}
  assert.equal(capturePosture(pelvis,m,{...source,digits:{}}).anchors[0].id,'hand_l')
  const [hand,foot]=clip.anchors
  assert.ok(contactDelta(m,hand).length()<1e-6)
  // Move a single triangle corner; its weight at the contact is 0.3.
  m.positions[3]+=.1
  assert.ok(Math.abs(contactDelta(m,hand).x-.03)<1e-6)
  m.positions[13]=.02
  assert.ok(Math.abs(contactDelta(m,foot).y+.02)<1e-6)
  assert.equal(capturePosture(body,mesh(.05),source).anchors.length,1)
  const back=mesh(-.005)
  assert.ok(contactDelta(back,capturePosture(body,back,source).anchors[0]).length()<1e-6)
})

test('pose clipboard preserves recipient identity and explicit zero bends, never aliases source controls',()=>{
  const clip=capturePosture(body,mesh(),source)
  const result=fitPosture(body,target,clip,()=>mesh())
  assert.ok(result.residual<1e-6)
  assert.deepEqual(result.state.digits.left,{grip:0,handWidth:2})
  assert.equal(result.state.digits.pinch,30)
  assert.equal(result.state.targets[0],174)
  assert.equal(result.state.head.name,'target')
  assert.equal(target.digits.left.grip,80)
  assert.ok(!('head' in clip.controls)&&!('targets' in clip.controls))
  result.state.angles.a[0]=8
  assert.equal(source.angles.a[0],2)
  assert.equal(clip.controls.angles.a[0],2)
  assert.equal(capturePosture(body,mesh(),{...source,poseOffsets:{}}),undefined)
  assert.throws(()=>fitPosture(body,target,clip,()=>({positions:[]})),/topology/)
  const copy=structuredClone(target)
  copyPosture(clip.controls,copy)
  assert.deepEqual(copy.angles,source.angles)
})
