import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {mkdtemp,readFile,readdir,rm,symlink,truncate,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {basename,join,resolve} from 'node:path'
import {checkDna,convertDna} from '../../services/character-dna/index.mjs'
import dna from '../../services/character-dna/recipe.json' with {type:'json'}
import pins from '../../services/character-pins.json' with {type:'json'}
import files from '../../services/pack-files.json' with {type:'json'}

async function stage(t,recipe){
  const dir=await mkdtemp(join(tmpdir(),'humanoit-dna-test-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  const outputs=Object.fromEntries(recipe.outputs.map((key,i)=>[key,join(dir,String(i))]))
  return {dir,outputs}
}

const inputs=process.env.HUMANOIT_DNA_TEST_INPUTS
const names=dna.inputs.map(path=>basename(path))

test('DNA converts only the declared publisher inputs to the matching pack keys',()=>{
  const spec=pins.groups.dna
  assert.equal(names.length,10)
  assert.equal(new Set(names).size,names.length)
  assert.deepEqual([...names].sort(),[...spec.inputs].sort())
  assert.deepEqual(dna.inputs,names.map(name=>pins.inputs[name].path))
  assert.equal(dna.outputs.length,4)
  assert.deepEqual([...dna.outputs].sort(),[...spec.outputs].sort())
  for(const key of dna.outputs)assert.equal(files[key].group,'character')
  for(const name of names){
    assert.match(pins.inputs[name].sha256,/^[a-f0-9]{64}$/)
    assert.ok(pins.inputs[name].bytes>0)
  }
})

test('DNA rejects invalid inputs and destinations before invoking local tools',async t=>{
  const {dir,outputs}=await stage(t,dna)
  const key=names[0],source=join(dir,'source'),link=join(dir,'link')
  const run=path=>convertDna({sources:{[key]:path},outputs})
  await assert.rejects(run(undefined),/Missing .* input/)
  await assert.rejects(run('relative'),/Missing .* input/)
  await writeFile(source,'test')
  await assert.rejects(run(source),/Invalid .* input/)
  await truncate(source,pins.inputs[key].bytes)
  let linked=false
  try{await symlink(source,link,'file');linked=true}
  catch(error){if(process.platform!=='win32'||error.code!=='EPERM')throw error}
  if(linked)await assert.rejects(run(link),/Invalid .* input/)
  const [a,b]=dna.outputs
  const invalid={...outputs,[a]:b?outputs[b]:'relative'}
  await assert.rejects(convertDna({sources:{},outputs:invalid}),/distinct staging paths/)
  const signal=AbortSignal.abort()
  await assert.rejects(checkDna({signal}),{name:'AbortError'})
  await assert.rejects(convertDna({sources:{},outputs,signal}),{name:'AbortError'})
  assert.deepEqual((await readdir(dir)).sort(),linked?['link','source']:['source'])
})

// Each opt-in directory contains the corresponding publisher basenames.
// No network requests, editor assets or licensed binaries are included.
test('DNA recreates the pinned files and rejects equal-length tampering',{skip:!inputs},async t=>{
  const {dir,outputs}=await stage(t,dna)
  const status=await checkDna()
  assert.ok(status.available,status.reason)
  const sources=Object.fromEntries(names.map(name=>[name,resolve(inputs,name)]))
  const fake=join(dir,'invalid'),first=names[0]
  await writeFile(fake,'tampered')
  await truncate(fake,pins.inputs[first].bytes)
  await assert.rejects(convertDna({sources:{...sources,[first]:fake},outputs}))
  assert.deepEqual(await readdir(dir),['invalid'])
  const controller=new AbortController()
  await assert.rejects(convertDna({sources,outputs,signal:controller.signal,
    progress:()=>setImmediate(()=>controller.abort())}),{name:'AbortError'})
  assert.deepEqual(await readdir(dir),['invalid'])
  const messages=[]
  await convertDna({sources,outputs,progress:message=>messages.push(message)})
  assert.ok(messages.length>=2)
  for(const [key,path] of Object.entries(outputs)){
    const bytes=await readFile(path)
    assert.equal(bytes.length,files[key].bytes,key)
    assert.equal(createHash('sha256').update(bytes).digest('hex'),files[key].sha256,key)
    if(key==='Tables/posing/solver-data.js')assert.ok(bytes.toString().startsWith('export const drivers='))
  }
})

test('DNA setup rolls back earlier writes when a later output already exists',{skip:!inputs},async t=>{
  const {dir,outputs}=await stage(t,dna)
  const sources=Object.fromEntries(dna.inputs.map(path=>[basename(path),resolve(inputs,basename(path))]))
  const target=outputs[dna.outputs[1]]
  await writeFile(target,'original')
  await assert.rejects(convertDna({sources,outputs}),{code:'EEXIST'})
  assert.deepEqual(await readdir(dir),[basename(target)])
  assert.equal(await readFile(target,'utf8'),'original')
})
