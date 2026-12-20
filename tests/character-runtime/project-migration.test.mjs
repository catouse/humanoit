import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {mkdtemp,realpath,mkdir,writeFile,rm} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {paintChart} from '../../src/character/paint-transfer.js'
import {mountCompatibility} from '../../scripts/character-runtime/local-compatibility.mjs'

test('legacy paint follows each quad corner when the diagonal changes',()=>{
  const template={faces:[0,1,2,3],vertex:[10,20,30,40],tex:[2,1,0,3],uv:[2,1,2,0,1,0,1,1]}
  const triangles=[10,20,40,20,30,40]
  const chart=paintChart(template,triangles,0,6,1)
  assert.deepEqual([...chart.indices],[2,1,3,1,0,3])
  assert.deepEqual([...chart.uv],[1,1,1,0,0,0,0,1])
  assert.throws(()=>paintChart(template,[10,20,50,20,30,40],0,6,1),/corner/)
  assert.throws(()=>paintChart(template,triangles,0,5,1),/topology/)
})
test('private migration is optional and serves only validated objects',async t=>{
  const home=await mkdtemp(join(await realpath(tmpdir()),'project-test-')),routes=new Map()
  t.after(()=>rm(home,{recursive:true,force:true}))
  await mountCompatibility(home,routes)
  assert.deepEqual([...routes],[['/character/local/manifest.json',Buffer.from('{}')]])
  const dir=join(home,'PrivateAssets','ProjectMigration')
  await mkdir(dir,{recursive:true})
  const source=Buffer.from('synthetic')
  const sha256=createHash('sha256').update(source).digest('hex')
  const manifest=join(dir,'manifest.json'),file=join(dir,sha256)
  await writeFile(manifest,JSON.stringify({paint:{sha256,bytes:source.length}}))
  await writeFile(file,source)
  await mountCompatibility(home,routes)
  assert.deepEqual(routes.get('/character/local/'+sha256),source)
  assert.equal(routes.size,2)
  await writeFile(file,Buffer.alloc(source.length))
  await assert.rejects(mountCompatibility(home,new Map()),/Damaged/)
  await writeFile(manifest,JSON.stringify({paint:{sha256:'../bad',bytes:1}}))
  await assert.rejects(mountCompatibility(home,new Map()),/Invalid/)
})
