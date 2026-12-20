import test from 'node:test'
import assert from 'node:assert/strict'
import {rig} from '../../scripts/qa/shape.mjs'
import {project,calculate} from '../../src/app/models.js'
import {stateFor} from '../../src/app/runtime.js'
import {loadEpicPresets} from '../../src/presets/epic.js'
import {normalizeProject} from '../../src/app/storage.js'
import {solveDesign} from '../../src/epic/design.js'
import {measureExtremity} from '../../src/extremities/measure.js'

const body=await rig()
const library=await loadEpicPresets(body)
const {min,max}=body.ranges()[27]
const drag={continueFit:true}
function close(actual,expected,eps,label){
  assert.ok(Math.abs(actual-expected)<=eps, `${label} changed from ${expected} to ${actual}`)
}
function frame(before,after){
  for(const id of [0,9,10,22,24,28,29])
    close(after.creatorValues[id],before.creatorValues[id],.001,body.contours[id].name)
  assert.deepEqual(after.raw.slice(body.shapeCount),before.raw.slice(body.shapeCount))
  for(const name of ['head','neck_01','neck_02','spine_05','pelvis','thigh_l','calf_l','foot_l','hand_l']){
    const j=body.jointNames.indexOf(name)*3
    assert.ok(j>=0,name)
    for(let i=j;i<j+3;i++)close(after.restJoints[i],before.restJoints[i],.00001,name)
  }
}

test('a fresh Petite lets Stable Fat expand the torso, limbs and hands from the fitted starting shape',()=>{
  for(const custom of [false,true]){
    const s=stateFor(undefined,'epic',library)
    s.custom=custom
    const start=calculate(body,s)
    const full=calculate(body,{...s,targets:{...s.targets,27:max}},drag)
    close(full.creatorValues[27],max,.001,'Fat')
    close(full.creatorValues[0],start.creatorValues[0],.001,'Height')
    assert.deepEqual(full.raw.slice(body.shapeCount),start.raw.slice(body.shapeCount))
    // Minimum gains in cm. A pinned forearm can stay narrow even as the elbow grows.
    for(const [id,gain] of [[4,30],[7,12],[11,6],[17,5],[18,3],[25,2],[19,2],[26,1]]){
      assert.ok(full.values[id]-start.values[id]>gain,body.contours[id].name+' stayed constrained')
    }
    // The hand tape misses the fingers. Measure their actual cross-sections in mm.
    for(const side of ['left','right']){
      const before=measureExtremity(body,start,'Hands',side).rows
      const after=measureExtremity(body,full,'Hands',side).rows
      for(const [i,row] of before.entries())for(const axis of ['Width','Depth']){
        const gain=after[i].metrics[axis].mm-row.metrics[axis].mm
        assert.ok(gain>.5,`${side} ${row.label} ${axis} only grew ${gain} mm`)
      }
    }
    assert.deepEqual(calculate(body,s,drag).raw,start.raw)
  }
})

test('Fat changes volume in both directions without stretching the frame or undoing neck edits',()=>{
  for(const key of ['asian','neutral']){
    const s=project(key)
    if(key==='asian'){
      const seed=solveDesign(body.native,body.presets,key).raw
      const raw=body.native.identityControls(seed,{local_joint_neck_01_0:-.6})
      const i=body.rawNames.indexOf('local_joint_neck_01_0')
      assert.ok(i>=0&&raw[i]!==seed[i])
      s.sourceRaw=Array.from(seed)
      s.sourceRaw[i]=raw[i]
    }
    const start=calculate(body,s),fat=start.creatorValues[27]
    for(const value of [fat-.01,min,max,fat]){
      const m=calculate(body,{...s,targets:{27:value}},drag)
      frame(start,m)
      close(m.creatorValues[27],value,.001,'Fat')
      if(value===fat)assert.deepEqual(m.raw,start.raw)
      else for(const id of [4,11])assert.ok((m.creatorValues[id]-start.creatorValues[id])*(value-fat)>0,body.contours[id].name)
    }
    assert.deepEqual(calculate(body,s,drag).raw,start.raw)
  }
})

test('Fat respects a fitted waist and height and keeps the result through reopen',()=>{
  const s={...project('asian'),targets:{0:164,4:68}}
  const start=calculate(body,s)
  s.targets[27]=start.creatorValues[27]+.75
  const m=calculate(body,s,drag)
  frame(start,m)
  close(m.creatorValues[4],start.creatorValues[4],.15,'Waist')
  close(m.creatorValues[27],s.targets[27],.005,'Fat')
  assert.ok(m.creatorValues[11]>start.creatorValues[11])
  assert.deepEqual(Object.keys(s.targets),['0','4','27'])
  const restored=normalizeProject({...s,solved:Array.from(m.raw)},library)
  const reopened=calculate(body,restored)
  assert.deepEqual(reopened.raw,m.raw)
  assert.deepEqual(reopened.creatorValues,m.creatorValues)
})

test('editing Fat starts from the exact stored Creator identity with existing pins',async()=>{
  const s=stateFor('asian','epic',library)
  s.targets={4:65,7:91}
  const entry=library.fromFrame(calculate(body,s))
  const b={...body,evaluate:entry.evaluate}
  const start=calculate(b,s)
  const fat=start.creatorValues[27]
  for(const value of [fat-.01,fat-.5,fat]){
    const m=calculate(b,{...s,targets:{...s.targets,27:value},solved:null},drag)
    frame(start,m)
    close(m.creatorValues[27],value,.005,'Fat')
    if(value===fat)assert.deepEqual(m.raw,start.raw)
  }
})

test('large Fat edits remeasure pinned circumferences on the changing surface',()=>{
  const s=project('asian')
  const base=calculate(body,s)
  const ids=[1,4,7,11]
  s.targets=Object.fromEntries(ids.map(i=>[i,base.creatorValues[i]]))
  const start=calculate(body,s)
  for(const value of [max,min]){
    const m=calculate(body,{...s,targets:{...s.targets,27:value}},drag)
    frame(start,m)
    for(const i of ids)close(m.creatorValues[i],start.creatorValues[i],.15,body.contours[i].name)
  }
})

test('an intervening native evaluation cannot replace a Fat drag or its starting pins',async()=>{
  const s=stateFor('asian','epic',library)
  s.targets={4:65,7:91}
  const entry=library.fromFrame(calculate(body,s))
  const b={...body,evaluate:entry.evaluate}
  const start=calculate(b,s)
  const edit={...s,solved:null}
  for(const value of [min,max]){
    body.native.evaluate(undefined,{0:182,1:101})
    frame(start,calculate(b,{...edit,targets:{...edit.targets,27:value}},drag))
  }
  // Releasing Fat should restore the same body and leave the other pins.
  assert.deepEqual(calculate(b,edit,drag).raw,start.raw)
})

test('Stable Fat stays near the fitted torso when the shoulder tape changes triangles',()=>{
  const s=project('asian')
  s.targets={0:169,1:97,3:76,4:61,14:47,20:41,21:39,23:27}
  const anchor=calculate(body,s)
  for(const fat of [-1.4,-1,.5]){
    const fit=calculate(body,{...s,targets:{...s.targets,27:fat}},drag)
    frame(anchor,fit)
    close(fit.creatorValues[27],fat,.001,'Fat')
    // Compare against the achieved fit, since the pins compete even before Fat.
    for(const i of [1,3,4,14,20,21,23])
      close(fit.creatorValues[i],anchor.creatorValues[i],i===21?.5:.15,body.contours[i].name)
  }
})
