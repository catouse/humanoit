import test from 'node:test'
import assert from 'node:assert/strict'
import {handContact} from '../../src/dynamics/contact.js'
import {rollFingerPads} from '../../src/dynamics/finger-roll.js'

// A sample of the opposite arm travelling from the base of the index
// to the tip. The two joint frames and sample are mirrored together.
function roll(x,y=6,{side='l',own=false,softness=1,bent=false}={}){
  const sign=side==='l'?1:-1,joints=[],rotations=[]
  const ids={side:[own?side:side==='l'?'r':'l']}
  function bone(key,x,y,angle=0){
    ids[key]=joints.length/3
    joints.push(x*.001,sign*y*.001,0)
    rotations.push(0,0,sign*Math.sin(angle/2),Math.cos(angle/2))
  }
  bone('hand_'+side,-80,0)
  bone('hand_'+(side==='l'?'r':'l'),900,0)
  bone('index_01_'+side,0,0)
  bone('index_02_'+side,36,0,bent?Math.PI/2:0)
  bone('index_03_'+side,bent?36:60,bent?24:0,bent?Math.PI/2:0)
  for(const name of ['thumb','middle','ring','pinky']){
    bone(name+'_02_'+side,0,-70)
    bone(name+'_03_'+side,20,-70)
  }
  const regions={arms:[0],torso:[],legs:[],hands:[]}
  const positions=[x*.001,y*sign*.001,0],start=positions.slice()
  const frame={positions,joints,rotations},pressure=new Float32Array(1)
  const touch=handContact(frame,regions,ids,softness,pressure)
  const tipOnly=positions.slice()
  rollFingerPads(frame,ids,regions,softness,pressure)
  const mm=q=>1000*Math.hypot(q[0]-start[0],q[1]-start[1],q[2]-start[2])
  return {travel:mm(positions),tip:mm(tipOnly),level:pressure[0],count:touch.count}
}

test('continuous support from proximal pad to the existing tip sphere',()=>{
  assert.equal(roll(15).tip,0)
  let last=roll(0).travel
  for(let i=0;i<=280;i++){
    const {travel,level}=roll(i/4)
    assert.ok(travel>1&&travel<=4)
    assert.ok(level>0&&level<=1)
    assert.ok(Math.abs(travel-last)<.13)
    last=travel
  }
  const tip=roll(70.08)
  assert.equal(tip.count,1)
  assert.ok(Math.abs(tip.travel-tip.tip)<1e-6)
})

test('bent and mirrored pads follow the joint frames, without doubling at the bend',()=>{
  for(const side of ['l','r']){
    const mid=roll(30,12,{side,bent:true})
    assert.ok(mid.travel>1.5&&mid.travel<1.8)
    assert.ok(roll(36,6,{side}).travel<1.8)
    assert.equal(roll(12,-6,{side}).travel,0)
    assert.equal(roll(12,16,{side}).travel,0)
    assert.equal(roll(12,6,{side,own:true}).travel,0)
    assert.equal(roll(12,6,{side,softness:0}).travel,0)
  }
})
