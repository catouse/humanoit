import {test} from 'node:test'
import assert from 'node:assert/strict'
import {project} from '../../src/app/models.js'
import {normalizeProject} from '../../src/app/storage.js'
import {isRigged,detachRig,rigSignature,checkRig,blocksRigEdit,identityKey,neutralState} from '../../src/rig/schema.js'
import {factorSkin} from '../../src/rig/transfer.js'
import {bestFour} from '../../src/rig/reduce.js'
import {chunks,writeGlb,compactGlb} from '../../src/rig/sparse.js'
import {poses,decodeShapes} from '../../src/rig/morphs.js'
import {enableFullSkin} from '../../src/rig/influences.js'
import * as T from 'three'
const close=(x,y,eps=1e-8)=>assert.ok(Math.abs(x-y)<eps,x+' differs from '+y)
async function character(){
 const s=project('asian')
 for(const [i,k] of ['body','rigBody','rigFace','rigShapes'].entries())
   s.attachments[k]={id:String(i).repeat(64),name:k+'.bin',bytes:i?11204410:4100011}
 s.rig={version:1,mode:'shapes',options:{multi:true,reel:true,clip:{id:'Idle',start:1,end:4.25}}}
 s.rig.signature=await rigSignature(s)
 return s
}
const read=async id=>({byteLength:11204410})
test('Neutral bind strips pose controls, keeps dimensions and source files, never mutates the user',async()=>{
 const s=await character()
 s.digits.left.grip=44;s.digits.left.width=18;s.digits.fingerSpread=23;s.head.expression={smile:1}
 s.angles.hand_l=[0,5,20];s.poseOffsets={hand_l:[0,0,0,.1,0,0]}
 const out=neutralState(s)
 assert.deepEqual(out.digits,{left:{width:18},right:{}})
 assert.deepEqual(out.head.expression,{})
 assert.equal(out.pose,'a');assert.deepEqual(out.angles,{});assert.equal(out.poseOffsets,null)
 assert.deepEqual(Object.keys(out.attachments),['body'])
 assert.equal(s.digits.left.grip,44);assert.equal(s.head.expression.smile,1);assert.ok(s.rig)
})
test('Rig signature survives appearance, file name, poses, camera, undo and reopen',async()=>{
 const s=await character(),key=identityKey(s)
 s.name='Portrait';s.look.hairColor='#816042';s.look.clothing=true;s.angles.hand_r=[12,3,-4];s.head.rawExpression={jawOpen:1}
 s.head.teeth.jawOpen=.71
 assert.equal(identityKey(s),key)
 const out=normalizeProject(JSON.parse(JSON.stringify(s)))
 assert.deepEqual(out.rig,s.rig);await checkRig(out,read)
 assert.ok(isRigged(out));const restored=detachRig(out)
 assert.equal(isRigged(restored),false)
 assert.deepEqual(Object.keys(restored.attachments),['body'])
 assert.equal(restored.pose,s.pose)
})
test('Rig validation checks each generated attachment, ownership and clip ranges',async()=>{
 const s=await character()
 const other=structuredClone(s);other.head.teeth.length=.2
 await assert.rejects(checkRig(other,read),/different neutral/)
 await assert.rejects(checkRig(s,async()=>({byteLength:11})),/incomplete/)
 for(const fn of [x=>delete x.attachments.rigFace,x=>x.rig.options.clip.id='no',x=>x.rig.options.clip.end=120,x=>x.rig.options.clip.start=6,x=>x.rig.mode='wrong',x=>delete x.rig]){
    const fresh=structuredClone(s);fn(fresh);assert.throws(()=>normalizeProject(fresh))
 }
})
test('Only the neutral modeling operations lock and unlocking is reversible',async()=>{
 const s=await character()
 for(const x of [['Face','Transform'],['Eyes','Shape'],['Body','Params'],['Hands','Shape'],['Feet','Shape']])assert.ok(blocksRigEdit(s,...x))
 for(const x of [['Face','Expression'],['Body','Measure'],['Hands','Pose'],['Feet','Pose'],['Hair','Hairstyle'],['Style','Makeup'],['Pose','Rigging']])assert.ok(!blocksRigEdit(s,...x))
})
test('Weighted skin reduction solves the constrained simplex including boundary optima',()=>{
 const test=(prior,expected)=>{
  const n=prior.length
  const G=Float64Array.from({length:n*n},(_,q)=>{
   const i=Math.floor(q/n),j=q%n
   return (i===j?1:0)-prior[i]-prior[j]
  })
  const result=bestFour(G,n)
  for(let i=0;i<n;i++)close(result[i],expected[i])
  close(result.reduce((a,b)=>a+b),1)
 }
 test([.1,.6,.3],[.1,.6,.3])
 test([-.5,1.2,.3],[0,.95,.05])
 test([.36,.26,.23,.09,.06],[.375,.275,.245,.105,0])
 test([0,0,0,1,0],[0,0,0,1,0])
})
test('Sparse skin solve matches direct multiplication on three axes',()=>{
 const n=11,rhs=Float64Array.from({length:3*n},(_,i)=>Math.sin(i))
 const matrix=Float64Array.from({length:n*n},(_,k)=>{
   const i=Math.floor(k/n),j=k%n
   return i===j?4:Math.abs(j-i)===1?1:(i+j===7?-.25:0)
 })
 const out=factorSkin(matrix.slice(),n)(rhs.slice())
 for(let i=0;i<n;i++)for(let k=0;k<3;k++){
   let sum=0
   for(let j=0;j<n;j++)sum+=out[3*j+k]*(i===j?matrix[i*n+j]*1.003+.02:matrix[i*n+j])
   close(sum,rhs[i*3+k])
 }
})
test('The Three.js adapter reconstructs a moving fifth influence after loader normalization',()=>{
 const g=new T.BufferGeometry()
 g.setAttribute('position',new T.Float32BufferAttribute([0,0,0],3))
 g.setAttribute('skinIndex',new T.Uint16BufferAttribute([0,1,2,3],4))
 g.setAttribute('skinWeight',new T.Float32BufferAttribute([.25,.25,.25,.25],4))
 g.setAttribute('joints_1',new T.Uint16BufferAttribute([4,0,0,0],4))
 g.setAttribute('weights_1',new T.Float32BufferAttribute([.125,0,0,0],4))
 const bones=Array.from({length:5},()=>new T.Bone())
 const mesh=new T.SkinnedMesh(g,new T.MeshStandardMaterial())
 mesh.bind(new T.Skeleton(bones));bones[4].position.z=2;bones[4].updateMatrixWorld()
 assert.equal(enableFullSkin(mesh),1);assert.equal(enableFullSkin(mesh),0)
 close(mesh.getVertexPosition(0,new T.Vector3()).z,.25)
 close(g.attributes.skinWeight.getX(0),.21875)
})
test('Sparse animation mesh preserves nonzero components and 4-byte alignment',()=>{
 const pos=new Float32Array(300);pos[50]=.81;pos[170]=.15
 const data=writeGlb({buffers:[{byteLength:1200}],bufferViews:[{buffer:0,byteOffset:0,byteLength:1200,byteStride:12}],
   accessors:[{componentType:5126,type:'VEC3',count:100,bufferView:0}],
   meshes:[{primitives:[{targets:[{POSITION:0}]}]}],scenes:[{nodes:[]}]},new Uint8Array(pos.buffer))
 const out=compactGlb(data),{json,bin}=chunks(out)
 assert.ok(out.length<data.length);assert.equal(json.accessors[0].sparse.count,2)
 assert.equal(json.accessors[0].bufferView,undefined)
 assert.ok(json.bufferViews.every(v=>v.byteOffset%4===0))
 assert.deepEqual([...new Uint16Array(bin.buffer,bin.byteOffset,2)],[16,56])
 close(new Float32Array(bin.buffer,bin.byteOffset+4,6)[2],pos[50])
})
test('The rig has 51 distinct poses without mouthClose and rejects incompatible shape archives',()=>{
 assert.equal(new Set(poses.map(x=>x.name)).size,51)
 assert.ok(!poses.some(p=>p.name==='mouthClose'))
 assert.throws(()=>decodeShapes(new Uint8Array(88)),/Incompatible/)
})

test('browser rig rebuilds from the saved identity without body or face DNA attachments',async()=>{
 for(const mode of ['joints','shapes']){
   const s=project('asian')
   if(mode==='shapes')s.attachments.rigShapes={id:'b'.repeat(64),bytes:11204410,name:'expressions.ark.gz'}
   s.rig={version:2,mode}
   s.rig.signature=await rigSignature(s)
   const restored=normalizeProject(JSON.parse(JSON.stringify(s)))
   const reads=[]
   await checkRig(restored,id=>{reads.push(id);return read(id)})
   assert.deepEqual(reads,mode==='shapes'?['b'.repeat(64)]:[])
   const wrong=structuredClone(restored)
   wrong.rig.version=1
   await assert.rejects(checkRig(wrong,read),/attachment/)
   restored.head.values.faceWidth=24
   await assert.rejects(checkRig(restored,read),/different neutral shape/)
 }
})
