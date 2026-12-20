// Exercise the actual Studio shader on a flat swatch with a cut across it.
// No character files, project state or editor server are required.
import assert from 'node:assert/strict'
import {build} from 'esbuild'
import {chromium} from 'playwright-core'

const bundle=await build({
  stdin:{resolveDir:process.cwd(),contents:`
    export * as T from 'three'
    export {bakeOutfit} from './src/studio/bake.js'
    export {createSurface,studioLook} from './src/studio/fabric.js'
    export {previewLayers} from './src/studio/base-layer.js'`},
  bundle:true,write:false,format:'iife',globalName:'swatch',define:{'import.meta.env':'{}'}
})
const browser=await chromium.launch({channel:'chrome',headless:true})
try{
  const page=await browser.newPage()
  const errors=[]
  page.on('console',msg=>{if(msg.type()==='error')errors.push(msg.text())})
  await page.addScriptTag({content:bundle.outputFiles[0].text})
  const {results,exportDiff}=await page.evaluate(async()=>{
    const {T,bakeOutfit,createSurface,studioLook,previewLayers}=swatch
    window.fetch=async url=>new Response(new Uint8Array(url.endsWith('micro-normal.bin')?1024*1024*4:8).fill(128))
    const body={engine:'momentum',anchor:Float32Array.of(-.1,1.3,0,.1,1.3,0,-.1,.8,0,.1,.8,0),
      regions:{arms:new Float32Array(4),shirt:new Float32Array(4).fill(1)}}
    const surface=await createSurface(body,{studio:true})
    const {material,attributes,uniforms:u}=surface
    material.defines.STUDIO_PREVIEW=1
    const plane=new T.PlaneGeometry(2,2)
    attributes.cut.array.set([-.1,1.3,.1,1.3,-.1,.8,.1,.8])
    for(const [key,value] of Object.entries(attributes))plane.setAttribute(key,value)
    const renderer=new T.WebGLRenderer(),scene=new T.Scene()
    const camera=new T.OrthographicCamera(-1,1,1,-1,.1,10)
    camera.position.z=2
    const size=64,target=new T.WebGLRenderTarget(size,size)
    renderer.setRenderTarget(target)
    scene.add(new T.Mesh(plane,material),new T.AmbientLight(0xffffff,1.8))
    function sample(opacity,replaced=false){
      previewLayers({opacity,color:'#2275ee'},'#aa6622')
      surface.refreshBaseTint()
      u.meshTop.value=u.meshShorts.value=replaced
      renderer.render(scene,camera)
      const pixels=new Uint8Array(size*size*4)
      renderer.readRenderTargetPixels(target,0,0,size,size,pixels)
      return pixels
    }
    const results={}
    const difference=(a,b)=>a.reduce((n,c,i)=>n+Math.abs(c-b[i]),0)
    for(const renderStyle of ['realistic','anime']){
      surface.update({...studioLook,renderStyle})
      const absent=sample(100,true),zero=sample(0),half=sample(50),full=sample(100)
      results[renderStyle]=[difference(zero,absent),difference(half,absent),difference(full,absent),difference(full,half)]
    }
    body.baseIndex=[0,1,2,3]
    const stage={figure:{body,surface},renderer,look:studioLook}
    function bake(opacity){
      previewLayers({opacity,color:'#2275ee'},'#aa6622')
      surface.refreshBaseTint()
      return bakeOutfit(stage,plane,size,{tile:0}).maps
    }
    const original=bake(100),hidden=bake(0)
    return {results,exportDiff:original.map((map,i)=>difference(map,hidden[i]))}
  })
  assert.deepEqual(errors,[])
  assert.deepEqual(exportDiff,[0,0,0,0])
  for(const [mode,[zero,half,full,step]] of Object.entries(results)){
    assert.equal(zero,0,mode+' left a visible material or hem at 0%')
    assert.ok(half>0&&full>half&&step>0,mode+' did not fade the swatch')
  }
  console.log({results,exportDiff})
}finally{await browser.close()}
