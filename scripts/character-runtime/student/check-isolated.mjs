import {loadIsolated} from '../isolated.mjs'
import {predict,predictSurface} from '../../../src/character/student.js'
import {skinForShape} from '../../../src/posing/skin.js'
import {updateHelpers} from '../../../src/epic/bind.js'
import {projectRegions} from '../../../src/conform/face-projection.js'
import {Quaternion} from 'three'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'

const [, ,home]=process.argv
const {body,head,pose,skinning}=await loadIsolated(home)
const skin=skinForShape(body)
let seed=415010
const sample=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/2147483648-1)
const results={}
function accept(name,a){
  if(!a.length||!a.every(Number.isFinite))throw Error('Non-finite '+name)
  const row=results[name]??={hash:createHash('sha256'),n:0}
  row.n+=a.length
  row.hash.update(a)
}
const p=new Float32Array(body.base.length),q=new Float64Array(body.jointBase.length)
const raw=body.originRaw.slice(),x=new Float64Array(16),w=new Float64Array(pose.count)
for(let i=0;i<64;i++){
  if(i)for(let k=0;k<raw.length;k++)raw[k]=sample()*2
  predictSurface(body,raw,p)
  const j=Float32Array.from(predict(body.jointPredictor,raw.subarray(body.shapeCount),q))
  updateHelpers(body,p,j)
  accept('position',p)
  accept('joints',j)
  x[0]=1
  for(let k=1;k<x.length;k++)x[k]=sample()
  const s=skin(x.subarray(1))
  assert.equal(s.offsets.length,body.vertexCount+1)
  accept('skin',s.weights)
  accept('connections',s.jointIds)
  accept('pose',predict(pose.predictor,x,w))
  const regions=head.patches.map(r=>({weights:Float64Array.from({length:r.modes},sample),
    quaternion:new Quaternion(),details:[],translation:[sample(),sample(),sample()],scale:1+sample()/10}))
  accept('face',projectRegions(head,regions,1))
}
for(const value of Object.values(results))value.hash=value.hash.digest('hex')
console.log(JSON.stringify({cases:64,results,skinEdges:skinning.jointIds.length},null,2))
