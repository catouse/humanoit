// Compare the installed reference and the direct reader in separate browsers'
// execution contexts. Only digests and counts cross the page boundary.
import assert from 'node:assert/strict'
import {chromium} from 'playwright-core'
import {components,componentRoute} from '../../src/character/components.js'

const [reference='5992',candidate='5987']=process.argv.slice(2)
assert.notEqual(reference,candidate)
const browser=await chromium.launch({channel:'chrome'})
async function check(port){
  assert.match(port,/^\d{4,5}$/)
  const origin='http://127.0.0.1:'+port
  const page=await browser.newPage()
  const loaded=new Set()
  page.on('request',r=>loaded.add(new URL(r.url()).pathname))
  await page.route(origin+'/comparison',r=>r.fulfill({contentType:'text/html',body:'<!doctype html>'}))
  await page.goto(origin+'/comparison')
  const result=await page.evaluate(async({geometryOnly,expectNative})=>{
    const {loadEpic}=await import('/src/epic/index.js')
    const body=await loadEpic({native:true})
    const head=await body.enableHead()
    const {readFaceFitModel}=await import('/src/conform/face-fit-model.js')
    const fit=await readFaceFitModel()
    const pose=await import('/src/posing/solver-data.js')
    const results={}
    let scalars=0,cases=0
    async function record(name,arrays,metadata){
      const bytes=new Uint8Array(arrays.reduce((n,a)=>n+a.byteLength,0))
      let start=0
      for(const a of arrays){
        if(!ArrayBuffer.isView(a)||!a.length)throw Error('Empty output in '+name)
        bytes.set(new Uint8Array(a.buffer,a.byteOffset,a.byteLength),start)
        start+=a.byteLength
      }
      const digest=await crypto.subtle.digest('SHA-256',bytes)
      results[name]=[...new Uint32Array(digest),JSON.stringify(metadata)]
    }
    await record('fitting',[fit.mean,fit.mask,...fit.patches.flatMap(p=>[p.ids,p.weights,p.pca])],
      fit.patches.map(p=>[p.id,p.modes,p.origin]))
    await record('pose',[pose.rows,pose.columns,pose.basis],[pose.drivers,pose.twists,pose.count])
    const tiles=body.originalLayout??body
    if(!!body.nativeOnly!==expectNative)throw Error('Wrong character profile')
    await record('welded',[body.quads.map(i=>tiles.baseIndex[i]),body.diagonal,body.triangles])
    if(!geometryOnly)await record('surface',[tiles.uv,tiles.baseIndex,body.quads,body.diagonal,tiles.indices,body.triangles])
    // Compare the coordinates that actually reach each rendered corner.
    const corners=new Float32Array(body.indices.length*2)
    for(let i=0;i<body.indices.length;i++){
      const j=body.indices[i]
      if(body.baseIndex[j]!==body.triangles[i])throw Error('Deformation split at '+i)
      corners[2*i]=body.tileUV?body.tileUV[2*j]:body.uv[2*j]*.5
      corners[2*i+1]=body.tileUV?body.tileUV[2*j+1]:body.uv[2*j+1]
    }
    if(!geometryOnly)await record('material corners',[corners])
    if((body.nativeOnly||body.originalLayout)&&(!body.tileUV||body.uv.length!==body.baseIndex.length*2||
       body.uv.some(v=>!(v>=0&&v<=1))))throw Error('Invalid native UV layout')
    await record('body',[body.base,body.basis,body.basisOffsets,body.basisIds,body.jointBasis,body.jointBase,
      body.globalBasis,body.poseSkin.coefficients,body.poseSkin.jointIds,body.poseSkin.offsets])
    async function run(name,settings={},values={},position='t'){
      const a=body.evaluate(values,position,{reference:true,source:'neutral',head:settings})
      const arrays=[a.positions,a.joints,a.normals,a.restPositions,a.restBodyPositions,a.restJoints,a.restRotations,
        a.raw,a.globals,a.head.anchor,a.head.teeth,a.head.eyeLeft,a.head.eyeRight,a.head.lashes]
      for(const array of arrays){
        for(let j=0;j<array.length;j++)if(!Number.isFinite(array[j]))throw Error('Invalid '+name)
        scalars+=array.length
      }
      await record(name,arrays,[a.values,a.stature])
      cases++
    }
    await run('initial')
    for(const {id,min,max} of head.controls)for(const value of [min,max])
      await run('slider/'+id+'/'+value,{values:{[id]:value}})
    for(const {id,min,max} of head.expressions)for(const value of min<0?[min,max]:[max])
      await run('expression/'+id+'/'+value,{expression:{[id]:value}})
    for(const {id,min,max} of head.teethControls)for(const value of [min,max])
      await run('dental/'+id+'/'+value,{teeth:{[id]:value},expression:{jawOpen:.45}})
    for(let variant=1;variant<=8;variant++)
      await run('legacy-dental/'+variant,{teeth:{variation:1,variant},expression:{smile:.6}})
    for(const {id} of head.lashes)await run('lashes/'+id,{lashes:id})
    for(let hfVariant=1;hfVariant<=head.reliefCount;hfVariant++)await run('relief/'+hfVariant,{hfVariant,hfStrength:1})
    for(const position of ['a','relaxed','stride','squat','reach','t'])
      for(const height of [158,172,186])await run(position+'/'+height,
        {values:{eyeSize:41,noseWidth:-30,chinDepth:12},expression:{jawOpen:.3}},{0:height},position)
    await run('reset')
    return {results,scalars,cases}
  },{geometryOnly:process.argv.includes('--native'),expectNative:port===candidate&&process.argv.includes('--native')})
  await page.close()
  const direct=port===candidate
  assert.equal(loaded.has(componentRoute+'surface.bin'),direct)
  assert.equal(loaded.has(componentRoute+'layout.bin'),direct)
  for(const [key,file] of components){
    assert.equal(loaded.has(componentRoute+file),direct,file)
    if(key.startsWith('Runtime/'))assert.equal(loaded.has(key.slice(7)),!direct,key)
  }
  assert.equal(result.cases,325)
  assert.deepEqual(result.results.initial,result.results.reset)
  return result
}
try{
  const [a,b]=await Promise.all([check(reference),check(candidate)])
  assert.equal(a.scalars,b.scalars)
  for(const key of Object.keys(a.results))assert.deepEqual(a.results[key],b.results[key],key)
  console.log({cases:b.cases,scalars:b.scalars,matchingGroups:Object.keys(b.results).length})
}finally{await browser.close()}
