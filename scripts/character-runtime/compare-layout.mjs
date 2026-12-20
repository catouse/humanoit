// The two local editors render into private GPU targets. Only digests of
// pixels and aggregate counts leave their isolated browser contexts.
import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
const [reference='5992',candidate='5987']=process.argv.slice(2)
assert.notEqual(reference,candidate)
const browser=await chromium.launch({channel:'chrome'})
async function check(port){
  assert.match(port,/^\d{4,5}$/)
  const page=await browser.newPage(),errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{if(m.type()==='error'&&!m.text().startsWith('WebSocket connection to \'ws://127.0.0.1:')&&
    !m.text().startsWith('[vite] failed to connect to websocket'))errors.push(m.text().slice(-400))})
  const origin='http://127.0.0.1:'+port
  await page.route('**/*',r=>{
    const url=new URL(r.request().url())
    if(url.origin!==origin)return r.abort()
    if(url.pathname==='/uv-test')return r.fulfill({contentType:'text/html',body:'<!doctype html>'})
    return r.continue()
  })
  await page.goto(origin+'/uv-test')
  const result=await page.evaluate(async direct=>{
    const {loadEpic}=await import('/src/epic/index.js')
    const {createFigure}=await import('/src/studio/figure.js')
    const {studioLook}=await import('/src/studio/fabric.js')
    const {exportGeometry,bakeOutfit}=await import('/src/studio/bake.js')
    const {portableTangents}=await import('/src/rig/surface.js')
    const {skinSurface,glb}=await import('/src/studio/rig-export.js')
    const T=await import(performance.getEntriesByType('resource').find(x=>x.name.includes('/three.js?')).name)
    const body=await loadEpic({native:true})
    await body.enableHead()
    const figure=await createFigure(body)
    const renderer=new T.WebGLRenderer({antialias:false})
    const scene=new T.Scene(),light=new T.DirectionalLight(0xffffff,2)
    light.position.set(1,2,4)
    scene.add(figure.group,light,new T.HemisphereLight(0xffffff,0x999999,1))
    const camera=new T.PerspectiveCamera(32,1,.01,12)
    const target=new T.WebGLRenderTarget(512,512)
    const digests={}
    async function record(key,bytes){
      const digest=await crypto.subtle.digest('SHA-256',bytes)
      digests[key]=[...new Uint32Array(digest)]
    }
    const look={...studioLook,clothing:true,shade:'studio',showHair:false}
    const pose=(pos,values,expr)=>body.evaluate(values,pos,{reference:true,source:'neutral',head:{expression:expr}})
    let m=pose('t',{},{}),rows=0
    async function view(key,y,dist,angle){
      camera.position.set(dist*Math.sin(angle),y,dist*Math.cos(angle))
      camera.lookAt(0,y,0)
      renderer.setRenderTarget(target)
      renderer.render(scene,camera)
      const pixels=new Uint8Array(512*512*4)
      renderer.readRenderTargetPixels(target,0,0,512,512,pixels)
      if(new Set(new Uint32Array(pixels.buffer)).size<128)throw Error('Empty view '+key)
      await record(key,pixels)
    }
    figure.update(m,look)
    const eyeY=m.head.eyeLeft[1]
    const faceY=Number.isFinite(eyeY)&&eyeY>1&&eyeY<2.5?eyeY:figure.geometry.boundingBox.max.y-.12
    await view('neutral',faceY,.56,0)
    // Exercise both original tiles with high-frequency authored images.
    const c=document.createElement('canvas')
    c.width=c.height=256
    const ctx=c.getContext('2d'),files={},inputs={}
    for(const name of ['Face','Body'])for(const kind of ['BaseColor','Normal','Roughness']){
      const id='map'+name+kind
      for(let i=0;i<256;i+=8)for(let j=0;j<256;j+=8){
        const bit=((i^j)&8)!==0
        ctx.fillStyle=kind==='Normal'?(bit?'#aa80f0':'#7799ff'):kind==='Roughness'?(bit?'#606060':'#dddddd'):
          (bit?(name==='Face'?'#ff33bb':'#2244ff'):'#00bb33')
        ctx.fillRect(i,j,8,8)
      }
      files[id]={id}
      inputs[id]=await (await new Promise(done=>c.toBlob(done))).arrayBuffer()
    }
    await figure.surface.overrides.restore(files,id=>inputs[id])
    look.textureOverrides=true
    figure.update(m,look)
    const attrs=figure.mesh.geometry.attributes
    if(!attrs.uv||!!attrs.tileUV!==direct||!figure.surface.overrides.enabled)throw Error('Texture path disabled')
    rows=body.baseIndex.length
    await view('mapped',faceY,.56,0)
    if(JSON.stringify(digests.mapped)===JSON.stringify(digests.neutral))throw Error('Overrides invisible')
    await view('profile',faceY,.56,Math.PI/2)
    await view('body',.92,3.8,.35)
    m=pose('reach',{0:172},{smile:.6})
    figure.update(m,look)
    await view('reach',.92,3.8,-.6)
    const g=exportGeometry(figure)
    skinSurface(g,body,m)
    portableTangents(g,body.originalLayout)
    if(!!g.attributes.uv1!==direct)throw Error('Incorrect export channels')
    for(const key of ['skinIndex','skinWeight','uv','position','normal','tangent']){
      const attr=g.attributes[key],n=attr.itemSize
      const expanded=new attr.array.constructor(g.index.count*n)
      for(let i=0;i<g.index.count;i++)for(let k=0;k<n;k++)expanded[n*i+k]=attr.array[g.index.array[i]*n+k]
      await record('export '+key,expanded)
    }
    for(let tile=0;tile<2;tile++){
      const {maps}=bakeOutfit({figure,renderer,look},g,512,{tile})
      for(const [i,pixels] of maps.entries())await record('bake '+tile+' '+i,pixels)
    }
    const bytes=await glb({figure,model:m,look,renderer},'UV check',256,null,{state:{engine:'epic'}})
    const viewData=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
    const end=20+viewData.getUint32(12,true)
    const json=JSON.parse(new TextDecoder().decode(bytes.subarray(20,end)))
    const node=json.nodes.find(n=>n.name==='Fitted body')
    const attributes=json.meshes[node.mesh].primitives[0].attributes
    for(const [name,key] of [['TEXCOORD_0','uv'],['TEXCOORD_1','uv1']]){
      if(!direct&&key==='uv1')continue
      const attr=g.attributes[key],a=json.accessors[attributes[name]],buffer=json.bufferViews[a.bufferView]
      const start=end+8+(buffer.byteOffset??0)+(a.byteOffset??0)
      if(a.count!==attr.count||a.componentType!==5126||a.type!=='VEC2')throw Error('Invalid GLB '+name)
      for(let i=0;i<a.count;i++)for(let k=0;k<2;k++){
        if(viewData.getFloat32(start+i*(buffer.byteStride??8)+k*4,true)!==attr.array[2*i+k])
          throw Error('GLB changed '+name+' at '+i)
      }
    }
    g.dispose();target.dispose();renderer.dispose();figure.dispose()
    return {digests,rows}
  },port===candidate)
  await page.close()
  assert.deepEqual(errors,[])
  return result
}
try{
  const a=await check(reference),b=await check(candidate)
  const mismatches=Object.keys(a.digests).filter(k=>String(a.digests[k])!==String(b.digests[k]))
  console.log({expectedRows:a.rows,actualRows:b.rows,comparisons:Object.keys(a.digests).length,mismatches})
  assert.deepEqual(mismatches,[])
}finally{await browser.close()}
