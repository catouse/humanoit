import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {tmpdir} from 'node:os'
import {mkdtemp,rm,writeFile,mkdir,realpath} from 'node:fs/promises'
import {join} from 'node:path'
import {readProfileFiles,components} from '../../scripts/character-runtime/profile.mjs'
import {requiredKeys} from '../../services/character-catalog.mjs'
import {inspectCharacter} from '../../services/character-install.mjs'

test('local profile covers only its five character files and keeps the other requirements',async t=>{
  const root=await mkdtemp(join(await realpath(tmpdir()),'profile-test-'))
  t.after(()=>rm(root,{recursive:true,force:true}))
  assert.equal(components.size,5)
  assert.equal(new Set(components.values()).size,5)
  const profile=new Map(Array.from(components.keys(),key=>[key,Buffer.from('fixture')]))
  const status=await inspectCharacter(root,root,undefined,undefined,profile)
  assert.deepEqual(new Set(status.present),new Set(components.keys()))
  assert.equal(requiredKeys.filter(k=>!status.present.includes(k)).length,10)
  assert.deepEqual((await inspectCharacter(root,root)).present,[])
})

test('reads parameter files unchanged and keeps support in separate buffers',async t=>{
  const root=await mkdtemp(join(await realpath(tmpdir()),'profile-test-'))
  t.after(()=>rm(root,{recursive:true,force:true}))
  for(const sub of ['parameters','support'])await mkdir(join(root,sub))
  const files={}
  for(const name of components.values()){
    for(const [folder,key] of [['parameters',name],['support',name.split('.')[0]+'.hcs']]){
      const data=Buffer.from('synthetic '+key)
      files[key]={bytes:data.length,sha256:createHash('sha256').update(data).digest('hex')}
      await writeFile(join(root,folder,key),data)
    }
  }
  const atlas=Buffer.from('synthetic atlas.hcs')
  files['atlas.hcs']={bytes:atlas.length,sha256:createHash('sha256').update(atlas).digest('hex')}
  await writeFile(join(root,'support','atlas.hcs'),atlas)
  await writeFile(join(root,'support','index.json'),JSON.stringify({version:1,files}))
  const assets=await readProfileFiles(root)
  assert.equal(assets.size,11)
  for(const [name,data] of assets)assert.equal(data.toString(),'synthetic '+name)
})
