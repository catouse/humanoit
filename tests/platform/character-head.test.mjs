import assert from 'node:assert/strict'
import {test} from 'node:test'
import {createHash} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {gunzipSync} from 'node:zlib'
import {mkdtemp,readFile,readdir,rm,symlink,writeFile,truncate} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {tmpdir} from 'node:os'
import {checkHead,checkPython,convertHead,verifyAndPackHead} from '../../services/character-head/index.mjs'
import {compressHead} from '../../services/character-head/archive.mjs'
import {expectedHash} from '../../services/package-catalog.mjs'
import {SetupError} from '../../services/character-download.mjs'
import files from '../../services/pack-files.json' with {type:'json'}
import pins from '../../services/character-pins.json' with {type:'json'}
import {readHead} from '../../src/head/archive.js'

const spec=pins.groups.head
const target='Runtime/head/model-v1.bin'

async function stage(t){
  const root=await mkdtemp(join(tmpdir(),'humanoit-face-'))
  t.after(()=>rm(root,{recursive:true,force:true}))
  return {root,output:join(root,'generated')}
}

test('the FACE archive uses only geometry, control and calibration data from the pinned revision',()=>{
  assert.deepEqual(spec.outputs,[target])
  assert.equal(new Set(spec.inputs).size,11)
  for(const name of spec.inputs){
    assert.match(name,/^[\w-]+\.(dna|json|binary|pca)$/)
    assert.match(pins.inputs[name].sha256,/^[a-f0-9]{64}$/)
    assert.ok(pins.inputs[name].bytes>0)
  }
})

test('face verification accepts only the current or original archive and rejects changed payloads',()=>{
  const record=files[target]
  assert.equal(expectedHash(record,record.bytes),record.sha256)
  assert.equal(expectedHash(record,record.legacy.bytes),record.legacy.sha256)
  assert.equal(expectedHash(record,record.legacy.bytes+11),undefined)
  const payload=Buffer.alloc(36161748)
  payload.write('FACE')
  assert.throws(()=>verifyAndPackHead(payload),error=>error instanceof SetupError&&
    /differed after conversion.*36161748 bytes, SHA-256 [a-f0-9]{64}/.test(error.message))
  const sample=Buffer.from('synthetic face payload')
  const a=compressHead(sample)
  assert.deepEqual(a,compressHead(sample))
  assert.deepEqual(gunzipSync(a),sample)
})

test('face rotations, tied UVs and skin projections are stable across numeric backends',async t=>{
  const {available,python}=await checkPython({modules:['numpy']})
  if(!available)return t.skip('NumPy is not installed')
  execFileSync(python,['-IB','-c',`
import runpy, numpy as np
head = runpy.run_path('services/character-head/convert.py')
canonical = head['canonical_rotations']
rotation = np.array([[1., -1e-16, 0.], [1e-16, 1., 0.], [0., 0., 1.]])
assert canonical(rotation).tobytes() == np.eye(3).tobytes()
assert canonical(rotation + 2e-15).tobytes() == canonical(rotation - 2e-15).tobytes()
assert canonical(rotation + 1e-4).tobytes() != canonical(rotation).tobytes()
try:
    canonical(np.array([np.nan]))
except ValueError:
    pass
else:
    raise AssertionError('nonfinite rotation')
uv = np.array([[1,0], [0,1], [0,0], [1,0], [0,0], [1,1]], 'f4')
for ids in (np.arange(6), np.arange(5,-1,-1)):
    assert head['lash_rows'](ids, uv).tolist() == [[2,0],[4,3],[1,5]]
rig = runpy.run_path('services/character-rig/convert.py')
dna = runpy.run_path('services/character-dna/convert.py')
region = np.tile(np.array([1e8, 1., -1e8, 1.], 'f4'), (4,1))
basis = np.ones((4,4),'f4')
for module in (rig,dna):
    projected = module['projection_product'](region,basis)
    assert projected.dtype == np.float32 and np.all(projected == 1.)
`])
})

test('head preparation rejects truncated or linked sources and preserves existing destinations',async t=>{
  const {root,output}=await stage(t)
  const key=spec.inputs[0],file=join(root,'raw'),link=join(root,'linked')
  await writeFile(file,'original')
  const run=input=>convertHead({output,sources:{[key]:input}})
  await assert.rejects(run(undefined),/Missing head model input/)
  await assert.rejects(run('relative'),/Missing head model input/)
  await assert.rejects(run(file),/Incompatible head model input/)
  let linked=false
  try{await symlink(file,link,'file');linked=true}
  catch(error){if(process.platform!=='win32'||error.code!=='EPERM')throw error}
  if(linked)await assert.rejects(run(link),/Incompatible head model input/)
  assert.deepEqual((await readdir(root)).sort(),linked?['linked','raw']:['raw'])
  await assert.rejects(convertHead({output:file,sources:{}}),/new head package staging path/)
  assert.equal(await readFile(file,'utf8'),'original')
})

test('cancellation stops face setup before probing Python or writing a staging file',async t=>{
  const {root,output}=await stage(t),signal=AbortSignal.abort()
  await assert.rejects(checkHead({signal}),{name:'AbortError'})
  await assert.rejects(convertHead({signal,sources:{},output}),{name:'AbortError'})
  assert.deepEqual(await readdir(root),[])
})

// Point this at an authorized input directory with the 12 basenames from
// character-pins.json. The test does not acquire data or execute input code.
const dir=process.env.HUMANOIT_HEAD_TEST_INPUTS
test('the head converter reproduces the exact installed archive and rejects tampering',
  {skip:!dir},async t=>{
    const {root,output}=await stage(t)
    const status=await checkHead()
    assert.ok(status.available,status.reason)
    const sources=Object.fromEntries(spec.inputs.map(key=>[key,resolve(dir,key)]))
    const stages=[]
    await convertHead({sources,output,progress:s=>stages.push(s)})
    const bytes=await readFile(output)
    assert.equal(bytes.length,files[target].bytes)
    assert.equal(createHash('sha256').update(bytes).digest('hex'),files[target].sha256)
    assert.ok(stages.length>=2)
    const model=await readHead({bytes})
    assert.equal(model.patches.length,22)
    assert.equal(model.jointNames.length,870)
    assert.equal(model.reliefCount,153)
    assert.equal(model.skinWeights.length,187767)
    const fake=join(root,'fake'),invalid=join(root,'invalid')
    await writeFile(fake,'bad source')
    await truncate(fake,pins.inputs['SKM_Face.dna'].bytes)
    await assert.rejects(convertHead({output:invalid,sources:{...sources,'SKM_Face.dna':fake}}),/could not be built/)
    assert.deepEqual((await readdir(root)).sort(),['fake','generated'])
  })
