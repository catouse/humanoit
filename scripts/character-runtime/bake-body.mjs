// Offline conversion of a user's installed blend reference into native
// displacement channels. Run on a fresh private preview, never in the build.
import {realpath,writeFile,cp,mkdir} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {createHash} from 'node:crypto'
import {gunzipSync} from 'node:zlib'
import {loadIsolated} from './isolated.mjs'
import {bodyExtras} from '../../src/epic/body-extras.js'
import {readAthletic,readRuntime} from '../../src/epic/package-reader.js'
import {readBodyState} from '../../src/state/binary.js'
import {readRegions,residuals} from '../../src/presets/epic.js'
import {characterRegions,neckFeatures} from '../../src/character/regions.js'
import {applyDefinition} from '../../src/epic/definition.js'
import {normals} from '../../src/math/mesh.js'

process.umask(0o077)
const [source,output]=process.argv.slice(2)
if(!source||!output)throw Error('Specify an existing preview and a new private preview directory.')
const home=await realpath(source),destination=resolve(output)
const repo=await realpath(new URL('../..',import.meta.url))
if(!destination.startsWith(await realpath(join(home,'..'))+'/')||destination.startsWith(home+'/')||
   destination.startsWith(repo+'/')||await realpath(join(destination,'..'))!==join(destination,'..'))throw Error('Choose a private sibling directory.')
const {assets,body:b}=await loadIsolated(home)
const spec=JSON.parse(assets.get('model.json'))
if(spec.athletic||!spec.definition)throw Error('Expected the original muscle-enabled profile.')
const src=readBodyState(await readAthletic())
if(src.delta!==1)throw Error('Invalid reference strength.')
const raw=bodyExtras(b).archiveRaw(src.gui.slice(0,b.rawNames.length+b.globalCount))
// The 100% endpoint is in the same coordinates as the Petite evaluator.
// Remove the parametric component. A regional slider can then scale the
// shape residual separately from the bone displacement, without double fits.
const offset=residuals(b,{raw,scale:src.scale,floor:src.floor,
  restPositions:Float32Array.from(src.positions,x=>x*.01),restJoints:Float32Array.from(src.joints,x=>x*.01)})
const [type,start,length]=spec.definition
const base=assets.get('calibration.bin')
if(type!=='f4'||start+4*length!==base.length)throw Error('Unexpected calibration layout.')
const blocks=[base.subarray(0,start)]
let cursor=start
function store(a){
  if(!a.every(Number.isFinite))throw Error('Invalid displacement.')
  const ref=['f4',cursor,a.length]
  blocks.push(Buffer.from(a.buffer,a.byteOffset,a.byteLength))
  cursor+=a.byteLength
  return ref
}
// Sample the maximum on the undeformed Petite mesh. Keep only signed
// normal travel so each subsequent edit follows the live surface.
const peak=Float64Array.from(b.originMesh)
const direction=normals(peak,b.triangles)
applyDefinition(b,peak,{muscleDefinition:100})
spec.definition=store(Float32Array.from({length:b.vertexCount},(_,i)=>{
  let dot=0,norm=0
  for(let k=3*i;k<3*i+3;k++){
    dot+=(peak[k]-b.originMesh[k])*direction[k]
    norm+=direction[k]**2
  }
  return norm?dot/norm:0
}))
spec.athletic={raw:store(raw),v:store(offset.v),j:store(offset.j),scale:offset.scale,floor:offset.floor}
// Calibrate only handle placement in units of local standard deviations.
// The editor derives weights and joint membership directly from deformation.
const initial=characterRegions(b)
const reference=readRegions(gunzipSync(await readRuntime('presets/regions-v1.bin')))
// Fit the narrow head/neck overlap on four folds and check the fifth.
// The model contains no per-vertex weights or source vertex indices.
function headWeights({table,weights,ids}){
  const values=new Float64Array(b.vertexCount)
  const {offset,count}=table.head
  for(let i=offset;i<offset+count;i++)values[ids[i]]=weights[i]
  return values
}
const before=headWeights(initial),expected=headWeights(reference)
const samples=[]
for(const [v,w] of before.entries())if(w>0&&w<1)
  samples.push({v,row:neckFeatures(b.base,v,w),target:expected[v]-w})
const n=samples[0].row.length,gram=Array.from({length:n},()=>new Float64Array(n+1))
for(const {v,row,target} of samples)if(v%5!==1){
  for(let i=0;i<n;i++){
    for(let j=0;j<n;j++)gram[i][j]+=row[i]*row[j]
    gram[i][n]+=row[i]*target
  }
}
for(let i=0;i<n;i++)gram[i][i]+=1e-5
for(let i=0;i<n;i++){
  const d=gram[i][i]
  for(let j=i;j<=n;j++)gram[i][j]/=d
  for(let k=0;k<n;k++)if(k!==i){
    const c=gram[k][i]
    for(let j=i;j<=n;j++)gram[k][j]-=c*gram[i][j]
  }
}
spec.neckResponse=gram.map(row=>row[n])
const regions=characterRegions({...b,neckResponse:spec.neckResponse})
const fitted=headWeights(regions)
const heldOut=samples.filter(s=>s.v%5===1)
const peakError=Math.max(...heldOut.map(({v})=>Math.abs(fitted[v]-expected[v])))
if(!(peakError<.005))throw Error('Neck blend validation failed.')
console.log('Held out',heldOut.length,'vertices. Peak weight error',peakError)
spec.markerLocations=regions.keys.map(key=>{
  const {offset,count}=regions.table[key],id=reference.table[key].landmark
  if(id<0)return null
  return [0,1,2].map(k=>{
    let mass=0,sum=0,sum2=0
    for(let i=offset;i<offset+count;i++){
      const x=b.base[3*regions.ids[i]+k],w=regions.weights[i]
      mass+=w;sum+=w*x;sum2+=w*x*x
    }
    const center=sum/mass,sigma=Math.sqrt(Math.max(0,sum2/mass-center*center))
    return sigma?Math.round(100*(b.base[3*id+k]-center)/sigma)/100:0
  })
})
const next=characterRegions({...b,neckResponse:spec.neckResponse,markerLocations:spec.markerLocations})
for(const key of regions.keys){
  const a=next.table[key],r=reference.table[key]
  if(a.landmark!==r.landmark||a.joints.length!==r.joints.length||a.joints.some(j=>!r.joints.includes(j)))
    throw Error('Regional calibration mismatch for '+key)
}
assets.set('model.json',Buffer.from(JSON.stringify(spec)))
assets.set('calibration.bin',Buffer.concat(blocks))
await mkdir(destination)
const folder=join(destination,'PrivateAssets'),dir=join(folder,'CharacterRuntime')
await mkdir(dir,{recursive:true})
for(const name of ['Library','Materials'])await cp(join(home,'PrivateAssets',name),join(folder,name),{recursive:true})
const hashes={}
for(const [key,bytes] of assets){
  hashes[key]=createHash('sha256').update(bytes).digest('hex')
  await writeFile(join(dir,key),bytes)
}
await writeFile(join(dir,'sha256.json'),JSON.stringify(hashes))
await loadIsolated(destination)
console.log('Verified blend endpoint,',regions.keys.length,'regions, joint membership and marker placement.')
