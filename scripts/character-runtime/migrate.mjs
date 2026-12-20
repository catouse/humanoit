// One-time, local-only conversion. Read verified inputs from the user's
// existing installation. Never serve the source store or modify a project.
import {readMountedFile} from '../../services/package-store.mjs'
import files from '../../services/pack-files.json' with {type:'json'}
import {createHash} from 'node:crypto'
import {mkdir,readFile,realpath,writeFile,rename} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {gunzipSync} from 'node:zlib'
import {readRuntime} from '../../src/epic/package-reader.js'
import {readArchive} from '../../src/dna/face.js'
import {makeRecord,bodySchema,faceSchema} from '../../src/character/migration-records.js'
import {assembly} from '../../src/dna/archive.js'
import {layout,slots} from '../../src/conform/topology.js'
import {selection} from '../../src/conform/fit-template.js'
import {topology} from '../../src/state/normals.js'
import {paintChart} from '../../src/character/paint-transfer.js'
import {nativeTiles} from './native-surface.mjs'
import {transferPlan} from './transfer.mjs'
import {packBodyDetail} from '../../src/platform/body-detail.js'
import {loadIsolated} from './isolated.mjs'

process.umask(0o077)
const {loadEnv}=await import('vite')
const preview=process.argv[2]||process.env.HUMANOIT_HOME||loadEnv('web',process.cwd(),'HUMANOIT_PREVIEW_HOME').HUMANOIT_PREVIEW_HOME
if(!preview)throw Error('Specify your private preview directory or set HUMANOIT_PREVIEW_HOME.')
const home=await realpath(preview)
const parent=await realpath(join(home,'PrivateAssets'))
const repo=await realpath(new URL('../..',import.meta.url))
if(parent===repo||parent.startsWith(repo+'/')||parent!==resolve(home,'PrivateAssets'))throw Error('Choose a private preview outside the checkout.')
const dir=join(parent,'ProjectMigration')
await mkdir(dir,{recursive:true})
if(await realpath(dir)!==dir)throw Error('Invalid conversion directory.')
const {body}=await loadIsolated(home)
const pins={}
const digest=b=>createHash('sha256').update(b).digest('hex')
async function put(name,bytes){
  const sha256=digest(bytes),path=join(dir,sha256)
  try{await writeFile(path,bytes,{flag:'wx'})}
  catch(e){if(e.code!=='EEXIST'||digest(await readFile(path))!==sha256)throw e}
  pins[name]={sha256,bytes:bytes.length}
}
async function record(name,data){
  await put(name,makeRecord(data))
}
async function optional(name,fn){
  try{await fn()}catch(error){console.warn('Skipped',name,error.message)}
}
for(const [key,entry] of Object.entries(files)){
  if(['stockings','textiles','momentum'].includes(entry.group))
    await optional(key,async()=>put(key,await readMountedFile(key)))
}
await optional('preview',async()=>put('petite.jpg',await readMountedFile('Runtime/thumbs/epic-asian.jpg')))
const masks=new Float32Array((await readRuntime('epic/custom-masks.bin')).slice().buffer)
await record('passes',{masks})
const a=await assembly(),t=await readArchive()
for(const key of Object.keys(slots))await record('layout-'+key,await layout(key))
const samples={}
for(const key of ['body','combined']){
  const known=new Uint8Array(body.vertexCount)
  if(key==='body')for(const i of a.bodyIndex0)known[i]=1
  else known.fill(1)
  samples[key]=selection(a,known,key==='body')
}
await record('samples',samples)
const subset=(obj,re)=>Object.fromEntries(Object.entries(obj).filter(([key])=>re.test(key)))
await record('normals',{faces:await topology(),...subset(a,/^(ids|w|delta)[123]$/)})
await record('body-schema',await bodySchema(a))
await record('face-schema',await faceSchema(t))
const original=paintChart(await layout('combined'),body.triangles,body.headEnd,body.triangles.length,1)
const transfer=transferPlan(original,nativeTiles(body).body,2048,4,null,{
  positions:body.base,triangles:body.triangles.subarray(body.headEnd)
})
for(let i=0;i<9;i++)await optional('relief '+i,async()=>{
  const raw=await readMountedFile('Skin/surface-'+i+'-2048.bin')
  const data=packBodyDetail(new Uint8Array(gunzipSync(raw)),2048)
  await put('native-relief-'+i,transfer({size:2048,data,channels:4,normal:true}).data)
})
const tmp=join(dir,'inventory-'+process.pid)
await writeFile(tmp,JSON.stringify(pins),{flag:'wx'})
await rename(tmp,join(dir,'manifest.json'))
console.log('Converted',Object.keys(pins).length,'local resources')
