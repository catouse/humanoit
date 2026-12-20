import test from 'node:test'
import assert from 'node:assert/strict'
import {Matrix4,Quaternion,Vector3} from 'three'
import {readGLB} from '../../src/conform/geometry.js'

// A 1.7 m spike in metres. The rigged file follows Blender's export of an
// FBX rig. The mesh node sits under an armature that is turned a quarter and
// scaled to centimetres, and the inverse binds of its joints cancel both.
// The tip is shared between Hips and Head with 8-bit weights that sum to 254.
const spike=[-.2,0,0,.2,0,0,0,0,.2,0,1.7,0]
function glb(rigged,lift=0){
  const doc={asset:{version:'2.0'},scene:0,scenes:[{nodes:[0]}],nodes:[{name:'Body',mesh:0}],
    meshes:[{primitives:[{attributes:{POSITION:0},indices:1}]}],
    accessors:[{componentType:5126,count:4,type:'VEC3',min:[-.2,0,0],max:[.2,1.7,.2]},{componentType:5123,count:12,type:'SCALAR'}]}
  const parts=[new Float32Array(spike),new Uint16Array([0,2,1,0,1,3,1,2,3,2,0,3])]
  if(rigged){
    const armature=new Matrix4().compose(new Vector3(),new Quaternion(Math.SQRT1_2,0,0,Math.SQRT1_2),new Vector3(.01,.01,.01))
    // Armature space is Z-up centimetres, so a joint 1 m up sits at z = -100.
    const joints=[[0,0,-100],[0,0,-170]]
    const inverse=joints.flatMap(t=>armature.clone().multiply(new Matrix4().makeTranslation(...t)).invert().toArray())
    doc.scenes[0].nodes=[1]
    doc.nodes[0].skin=0
    doc.nodes.push({name:'Armature',rotation:[Math.SQRT1_2,0,0,Math.SQRT1_2],scale:[.01,.01,.01],children:[0,2,3]},
      {name:'Hips',translation:joints[0]},{name:'Head',translation:[0,0,joints[1][2]-100*lift]})
    doc.skins=[{joints:[2,3],inverseBindMatrices:2}]
    Object.assign(doc.meshes[0].primitives[0].attributes,{JOINTS_0:3,WEIGHTS_0:4})
    doc.accessors.push({componentType:5126,count:2,type:'MAT4'},{componentType:5121,count:4,type:'VEC4'},
      {componentType:5121,normalized:true,count:4,type:'VEC4'})
    parts.push(new Float32Array(inverse),new Uint8Array([0,0,0,0,0,0,0,0,0,0,0,0,0,1,0,0]),
      new Uint8Array([255,0,0,0,255,0,0,0,255,0,0,0,127,127,0,0]))
  }
  let length=0
  doc.bufferViews=parts.map((part,i)=>{
    const view={buffer:0,byteOffset:length,byteLength:part.byteLength}
    doc.accessors[i].bufferView=i
    length+=(part.byteLength+3)&~3
    return view
  })
  doc.buffers=[{byteLength:length}]
  const text=Buffer.from(JSON.stringify(doc))
  const jsonLength=(text.length+3)&~3
  const out=Buffer.alloc(jsonLength+length+28,32)
  const word=(i,v)=>out.writeUInt32LE(v,i)
  word(0,0x46546c67);word(4,2);word(8,out.length);word(12,jsonLength);word(16,0x4e4f534a)
  text.copy(out,20);word(20+jsonLength,length);word(24+jsonLength,0x004e4942)
  for(const [i,part] of parts.entries())Buffer.from(part.buffer).copy(out,28+jsonLength+doc.bufferViews[i].byteOffset)
  return new Uint8Array(out)
}
const near=(a,b)=>a.length===b.length&&a.every((x,i)=>Math.abs(x-b[i])<1e-3)

test('a body skinned to a turned, centimetre armature reads as a viewer shows it',()=>{
  for(const scan of [false,true]){
    const plain=readGLB(glb(false),{scan}),rigged=readGLB(glb(true),{scan})
    assert.deepEqual(Array.from(plain.positions),spike.map(x=>Math.fround(Math.fround(x)*100)))
    assert.ok(near(rigged.positions,plain.positions),'positions cm '+Array.from(rigged.positions,x=>+x.toFixed(3)))
    assert.deepEqual(rigged.triangles,plain.triangles)
    assert.ok(near(rigged.joints.get('Head').position,[0,1.7,0]))
  }
})
test('a posed joint moves the vertices it holds by their share',()=>{
  const {positions,joints}=readGLB(glb(true,.2))
  assert.ok(near(joints.get('Head').position,[0,1.9,0]))
  assert.ok(near(positions,[-20,0,0,20,0,0,0,0,20,0,180,0]),'positions cm '+Array.from(positions,x=>+x.toFixed(3)))
})
