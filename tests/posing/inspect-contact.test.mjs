import {test} from 'node:test'
import assert from 'node:assert/strict'
import {BufferGeometry,Float32BufferAttribute} from 'three'
import {contactPatch,inspectContact} from '../../src/posing/inspect-contact.js'

function patch(points,faces=[0,1,2]){
  const g=new BufferGeometry()
  g.setAttribute('position',new Float32BufferAttribute(points,3))
  return g.setIndex(faces)
}
const floor=patch([-1,0,-1,0,0,1,1,0,-1])
const near=(result,value)=>assert.ok(Math.abs(result.distance-value)<1e-6)

test('clearance measures faces and detects a shallow crossing without editing the mesh',()=>{
  const index=floor.index.array.slice()
  const sample=y=>patch([-.1,y,0,.1,.02,0,0,.02,.1])
  near(inspectContact(sample(.006),floor),.006)
  near(inspectContact(sample(0),floor),0)
  for(const pair of [[sample(-.003),floor],[floor,sample(-.003)]]){
    const contact=inspectContact(...pair)
    near(contact,-.003)
    assert.ok(contact.sampled)
  }
  near(inspectContact(sample(-.003),.007),-.010)
  assert.equal(inspectContact(null,floor),null)
  assert.deepEqual(floor.index.array,index)
  assert.equal(floor.boundsTree,undefined)
})

test('region uses the posed mesh, omitting the joint seam and isolated vertices',()=>{
  const body={jointNames:['indextoe_01_l','calf_l'],triangles:[0,1,2,2,3,4]}
  const model={positions:[0,.012,0,1,.02,0,0,.01,1,1,-1,0,1,-2,1],
    skin:{offsets:[0,1,2,3,4,5],jointIds:[0,0,0,1,0]}}
  near(inspectContact(contactPatch(body,model,'foot_l')),.01)
  assert.equal(contactPatch(body,model,'hand_l'),null)
  assert.equal(contactPatch(body,model,'foot_r'),null)
})
