import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
const [reference='5992',candidate='5991']=process.argv.slice(2)
assert.notEqual(reference,candidate)
const student=process.argv.includes('--student')
const browser=await chromium.launch({channel:'chrome'})
async function check(port){
  assert.match(port,/^\d{4,5}$/)
  const page=await browser.newPage(),errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{
    if(port===reference&&new URL(m.location().url||origin,origin).pathname==='/footsie2/binding.json'&&m.text().includes('404'))return
    if(m.type()==='error'&&!m.text().startsWith('WebSocket connection to \'ws://127.0.0.1:')&&
    !m.text().startsWith('[vite] failed to connect to websocket'))errors.push(m.text().slice(-400))})
  const origin='http://127.0.0.1:'+port
  await page.route('**/*',r=>{
    const url=new URL(r.request().url())
    if(url.origin!==origin)return r.abort()
    if(url.pathname==='/uv-test')return r.fulfill({contentType:'text/html',body:'<!doctype html>'})
    return r.continue()
  })
  const requests=[]
  page.on('request',r=>requests.push(new URL(r.url()).pathname))
  page.on('response',r=>{if(!r.ok())console.log('Unavailable',new URL(r.url()).pathname,r.status())})
  await page.goto(origin+'/uv-test')
  const result=await page.evaluate(async ({native,compareStudent})=>{
    const {loadEpic}=await import('/src/epic/index.js')
    const {createFigure}=await import('/src/studio/figure.js')
    const {studioLook}=await import('/src/studio/fabric.js')
    const {facePackages,localFacePackages,readLibraryFile,faceRecipe}=await import('/src/content/character-library.js')
    const {prepareEyeSurfaces}=await import('/src/portrait/eye-accessories.js')
    const {prepareLookEyes}=await import('/src/portrait/eye-atlas.js')
    const {prepareMakeup}=await import('/src/portrait/makeup-material.js')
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
    const views={}
    async function view(key,y,dist,angle){
      camera.position.set(dist*Math.sin(angle),y,dist*Math.cos(angle))
      camera.lookAt(0,y,0)
      renderer.setRenderTarget(target)
      renderer.render(scene,camera)
      const pixels=new Uint8Array(512*512*4)
      renderer.readRenderTargetPixels(target,0,0,512,512,pixels)
      if(new Set(new Uint32Array(pixels.buffer)).size<128)throw Error('Empty view '+key)
      views[key]=await new Promise(resolve=>{
        const reader=new FileReader()
        reader.onload=()=>resolve(reader.result.split(',')[1])
        reader.readAsDataURL(new Blob([pixels]))
      })
    }
    if(!!body.nativeOnly!==native)throw Error('Unexpected layout')
    for(const item of [...facePackages,...localFacePackages]){
      const recipe=faceRecipe(item,await readLibraryFile(item.keys[0]))
      const look={...studioLook,...recipe.look,clothing:true,shade:'studio',showHair:false,hair:'none'}
      await Promise.all([prepareEyeSurfaces(look),prepareLookEyes(look),prepareMakeup(look.creatorMakeup)])
      const m=body.evaluate({},'t',{reference:true,source:'neutral',head:recipe.head})
      for(const skin of ['procedural','porcelain','porcelain-gray']){
        look.skinLibrary=skin
        figure.update(m,look)
        await figure.surface.library.ready()
        const y=m.head.eyeLeft[1]
        const center=y>1&&y<2.5?y:figure.geometry.boundingBox.max.y-.12
        await view(item.id+' '+skin,center,.52,0)
        if(compareStudent&&skin==='procedural'){
          await view(item.id+' profile',center,.52,Math.PI/2)
          await view(item.id+' three quarter',center,.52,-.7)
        }
      }
    }
    if(compareStudent){
      const look={...studioLook,shade:'studio',clothing:true,showHair:false}
      for(const [height,pose] of [[160,'t'],[183,'reach'],[196,'stride']]){
        const m=body.evaluate({0:height},pose,{reference:true,source:'neutral',head:{values:{chinDepth:32,eyeSize:-41}}})
        figure.update(m,look)
        for(const angle of [0,.75,Math.PI/2])await view('Body '+height+' '+angle.toFixed(2),height*.005,4.25,angle)
      }
      // Replay the largest observed deviation, including the preceding
      // measurements. A single direct solve wouldn't exercise that path.
      const c=body.controls.find(c=>c.id===23)
      const prior=new Float32Array(body.rawNames.length)
      let solved,values
      for(let i=0;i<=4;i++){
        values={[c.id]:c.min+(c.max-c.min)*(.15+.7*i/14)}
        solved=body.native.evaluate(prior,values,{follow:i>0,solve:true}).raw
      }
      const m=body.evaluate(values,'t',{reference:true,source:'neutral',head:{},solved})
      figure.update(m,look)
      await view('Drag full',.9,4.25,0)
      await view('Drag shoulder',1.36,1.25,0)
    }
    const {loadFootProfile}=await import('/src/app/footsie-profile.js')
    await loadFootProfile()
    const look={...studioLook,shade:'studio',clothing:true,showHair:false,footDetail:{left:{studySkin:100},right:{studySkin:100}}}
    const m=body.evaluate({},'t',{reference:true,source:'neutral'})
    figure.update(m,look)
    if(figure.surface.uniforms.footLayer.value<0)throw Error('Foot map disabled')
    await view('Fitted feet',.078,.87,.12)
    if(native){
      const {exportGeometry,bakeOutfit}=await import('/src/studio/bake.js')
      const g=exportGeometry(figure)
      const names=new Set()
      for(let i=0;i<9;i++){
        look.skinBodyTexture=i
        figure.update(m,look)
        const {generatedRelief,bodyDetailMap,bodyDefinition}=figure.surface.uniforms
        if(!generatedRelief.value||!bodyDefinition.value)throw Error('Procedural detail disabled')
        names.add(bodyDetailMap.value.name)
      }
      if(names.size!==9)throw Error('Missing body relief variants')
      for(const tile of [0,1]){
        const {maps}=bakeOutfit({figure,renderer,look},g,512,{tile})
        if(maps.length!==4||maps.some(m=>!m.some(x=>x)))throw Error('Empty bake')
      }
      g.dispose()
    }
    target.dispose();renderer.dispose();figure.dispose()
    return views
  },{native:student||port===candidate,compareStudent:student})
  await page.close()
  assert.deepEqual(errors,[])
  if(port===candidate){
    if(student){
      assert.ok(requests.some(x=>x.endsWith('face.student')))
      assert.ok(!requests.some(x=>/character-runtime.*\.(v8|f32)$/.test(x)))
    }
    for(const key of ['CatEye','HighCurve'])assert.ok(requests.some(x=>x.endsWith('makeup-'+key+'.gz')))
    assert.ok(requests.some(x=>x.endsWith('/foot.gz')))
    assert.deepEqual(requests.filter(x=>x.startsWith('/api/humanoit/body-detail')||x.includes('atlas.hcs')),[])
  }
  return result
}
try{
  const a=await check(reference),b=await check(candidate)
  for(const key of Object.keys(a)){
    const x=Buffer.from(a[key],'base64'),y=Buffer.from(b[key],'base64')
    let sum=0,changed=0,max=0
    for(let i=0;i<x.length;i+=4){
      let diff=0
      for(let c=0;c<3;c++){
        const d=Math.abs(x[i+c]-y[i+c])
        sum+=d;diff=Math.max(diff,d)
      }
      max=Math.max(max,diff)
      if(diff>8)changed++
    }
    const mean=sum/(3*x.length/4)
    console.log(key,{mean,max,above8:changed})
    if(student){assert.ok(mean<1&&changed<2622,key);continue}
    if(key.startsWith('sora-05'))assert.equal(max,0)
    if(key.startsWith('lexi'))assert.ok(mean<.05&&changed<100)

  }
}finally{await browser.close()}
