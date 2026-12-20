import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {mkdtemp,readFile,readdir,rm,symlink,writeFile} from 'node:fs/promises'
import {basename,join,resolve} from 'node:path'
import {tmpdir} from 'node:os'
import {checkRig,convertRig} from '../../services/character-rig/index.mjs'
import recipe from '../../services/character-rig/recipe.json' with {type:'json'}
import pins from '../../services/character-pins.json' with {type:'json'}
import files from '../../services/pack-files.json' with {type:'json'}

async function sandbox(t){
  const dir=await mkdtemp(join(tmpdir(),'humanoit-test-rig-'))
  t.after(()=>rm(dir,{force:true,recursive:true}))
  const outputs=Object.fromEntries(recipe.outputs.map(key=>[key,join(dir,key)]))
  const run=(sources,opts={})=>convertRig({sources,outputs,...opts})
  return {dir,outputs,run}
}

test('the rig recipe uses the reviewed sources and produces only catalogued character data',()=>{
  const group=pins.groups.rig
  assert.deepEqual(group.inputs.map(name=>pins.inputs[name].path),recipe.inputs)
  assert.deepEqual(group.outputs,recipe.outputs)
  assert.equal(new Set(group.inputs).size,11)
  assert.equal(new Set(group.outputs).size,7)
  for(const name of group.inputs){
    assert.equal(basename(name),name)
    assert.match(pins.inputs[name].sha256,/^[a-f0-9]{64}$/)
  }
  for(const key of group.outputs)assert.equal(files[key].group,'character')
})

test('rig staging rejects missing, truncated and linked source files before invoking Python',async t=>{
  const {dir,run}=await sandbox(t)
  const source=join(dir,'small'),link=join(dir,'link')
  const [first]=pins.groups.rig.inputs
  await assert.rejects(run({}),/Missing rig input/)
  await assert.rejects(run({[first]:'relative'}),/Missing rig input/)
  await writeFile(source,'test')
  await assert.rejects(run({[first]:source}),/Incompatible rig input/)
  let linked=false
  try{await symlink(source,link,'file');linked=true}
  catch(error){if(process.platform!=='win32'||error.code!=='EPERM')throw error}
  if(linked)await assert.rejects(run({[first]:link}),/Incompatible rig input/)
  assert.deepEqual((await readdir(dir)).sort(),linked?['link','small']:['small'])
})

test('rig conversion preserves existing files and rejects duplicate paths or cancellation',async t=>{
  const {dir,outputs,run}=await sandbox(t)
  const [first,second]=recipe.outputs
  const signal=AbortSignal.abort()
  await assert.rejects(checkRig({signal}),{name:'AbortError'})
  await assert.rejects(run({},{signal}),{name:'AbortError'})
  await assert.rejects(run({},{outputs:{...outputs,[first]:outputs[second]}}),/distinct rig staging path/)
  const prior=join(dir,'saved')
  await writeFile(prior,'unchanged')
  await assert.rejects(run({},{outputs:{...outputs,[first]:prior}}),/distinct rig staging path/)
  assert.equal(await readFile(prior,'utf8'),'unchanged')
  assert.deepEqual(await readdir(dir),['saved'])
})

// Supply the private, licensed source cache to exercise the real conversion.
// The sample files, request and outputs stay outside the checkout.
const cache=process.env.HUMANOIT_RIG_TEST_INPUTS
test('the full rig reproduces the pinned binary archives and literal tables from local inputs',
  {skip:!cache},async t=>{
    const {outputs,run,dir}=await sandbox(t)
    const available=await checkRig()
    assert.ok(available.available,available.reason)
    const sources=Object.fromEntries(pins.groups.rig.inputs.map(name=>[name,resolve(cache,name)]))
    const controller=new AbortController()
    await assert.rejects(run(sources,{signal:controller.signal,progress:()=>controller.abort()}),{name:'AbortError'})
    assert.deepEqual(await readdir(dir),[])
    const stages=[]
    await run(sources,{progress:step=>stages.push(step)})
    assert.ok(stages.length>=2)
    for(const [key,path] of Object.entries(outputs)){
      const bytes=await readFile(path)
      assert.equal(bytes.length,files[key].bytes,key)
      assert.equal(createHash('sha256').update(bytes).digest('hex'),files[key].sha256,key)
      if(key==='Tables/conform/custom/presets.js')assert.ok(bytes.toString().startsWith('export const faceVertexCount='))
    }
  })
