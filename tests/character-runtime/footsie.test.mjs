import assert from 'node:assert/strict'
import test from 'node:test'
import {once} from 'node:events'
import {createServer} from 'node:http'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {profileAddons} from '../../scripts/character-runtime/profile.mjs'
import {bindingKey} from '../../services/content-catalog.mjs'
import {packageBase,fileRoute} from '../../services/package-catalog.mjs'
import {packageHandler} from '../../services/package-service.mjs'
import {epicRequest} from '../../services/epic-local.mjs'
import {footTopology} from '../../src/extremities/foot-residual.js'
import {footCageMap} from '../../src/extremities/foot-anatomy-map.js'

test('a profile exposes only pinned optional bindings',()=>{
  const files=new Map([['unrelated.json',Buffer.from('fixture')]])
  assert.equal(profileAddons(files).size,0)
  files.set('binding.json',Buffer.from('invalid'))
  assert.throws(()=>profileAddons(files),/checksum/)
})

test('the editor sees the same optional binding through inventory and both readers',async t=>{
  const root=await mkdtemp(join(tmpdir(),'test-footsie-'))
  const profile=new Map()
  profile.addons=new Map()
  const handle=packageHandler({root,pack:root,profile})
  const server=createServer((req,res)=>handle(req,res,()=>epicRequest(req,res,()=>res.writeHead(404).end(),profile)))
  t.after(async()=>{
    server.close()
    await rm(root,{recursive:true,force:true})
  })
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const get=path=>fetch('http://127.0.0.1:'+server.address().port+path)
  const present=async()=> (await (await get(packageBase)).json()).present.includes(bindingKey)
  assert.equal(await present(),false)
  const fixture=Buffer.from('synthetic mounted binding')
  profile.addons.set(bindingKey,fixture)
  assert.equal(await present(),true)
  for(const path of [fileRoute(bindingKey),'/footsie2/binding.json']){
    const response=await get(path)
    assert.equal(response.status,200)
    assert.deepEqual(Buffer.from(await response.arrayBuffer()),fixture)
  }
})

test('a compact foot binding follows welded triangles across UV seams and rejects changed topology',()=>{
  const mesh={anchor:new Float32Array(12),triangles:Uint32Array.of(0,1,2,2,3,0)}
  const fit={topology:footTopology(mesh),left:{map:[0,1]},right:{map:[2,3]}}
  const chart={...mesh,baseIndex:Uint32Array.of(0,1,2,3,2),indices:Uint32Array.of(0,1,2,4,3,0)}
  for(const side of ['left','right'])assert.deepEqual([...footCageMap(chart,fit,side)],fit[side].map)
  const incompatible={...chart,triangles:Uint32Array.of(0,1,2,2,0,3)}
  assert.throws(()=>footCageMap(incompatible,fit,'left'),/matching Humanoit body topology/)
})
