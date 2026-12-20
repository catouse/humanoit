import test from 'node:test'
import assert from 'node:assert/strict'
import {build} from 'esbuild'
import {createWizard} from '../../src/wizard/model.js'

// Replace the GPU/model boundaries with deterministic local results. Exercise
// the real wizard dispatch, isolation of the reference board and final edit.
const mocks={
  packages:'export function packageStatus(){throw Error("Unexpected package check")}',
  detect:`export async function detect(image){
    const points=[]
    for(const [i,x] of [[33,-.2],[263,.2],[1,image.src.endsWith('profile')?.2:0]])points[i]={x,confidence:1}
    return {points,src:image.src}
  }`,
  features:`export function createView(ctx,pair,data,portrait,scope){
    if(!portrait||scope!=='photo'||pair.item()!==ctx.s.attachments.faceReferenceFront)throw Error('wrong reference')
    return {measure:()=>({placement:{x:123}})}
  }`,
  solve:`export async function fitColors(ctx,s,pair,data,step,skinOnly){
    await step('Sampling')
    if(pair.item().x!==123||s.head.teeth.jawOpen||s.look.showHair)throw Error('not calibrated')
    return {state:{...s,look:{...s.look,skin:data.src,...(skinOnly?{}:{eyeColor:'new'})}},
      info:{changed:1,start:22,end:9}}
  }`,
  'fit-light':`export async function fitLight(ctx,s,pair,data,step,lightingOnly){
    if(!lightingOnly)throw Error('unprotected geometry')
    return {state:{...s,look:{...s.look,keyPower:65}},info:{changed:1}}
  }`,
  'fit-brows':`export async function fitBrows(ctx,s,data,step){
    if(s.look.browDensity===0)return {info:{changed:0,reason:'Brows hidden.'}}
    return {state:{...s,look:{...s.look,browColor:'new'},head:{...s.head,anatomy:{left:{hairPeak:8}}}},
      info:{changed:2,obscured:'right'}}
  }`,
  index:`export async function autoAlign(ctx,pairs,face,scope,outline,options){
    if(!face||scope!=='eyes'||!options.temporaryPhotos||ctx.loading)throw Error('wrong alignment scope')
    return ctx.task('eyes',async()=>{
      options.guard()
      ctx.edit(s=>{s.head={...s.head,anatomy:{left:{irisHeight:7}},values:{eyeSize:4}}})
      return {message:'Fitted iris. Undo to restore.',results:[{changed:2}]}
    })
  }`,
  portrait:`export async function fitPortraitLips(ctx,image,{shape,signal,progress}){
    signal.throwIfAborted()
    if(ctx.loading)throw Error('wrong lip fit')
    progress('Capturing')
    if(shape)return {head:{...ctx.s.head,values:{eyeSize:4,mouthWidth:7}},look:{lipMap:'wrong'},info:{before:8,after:3}}
    if(ctx.s.look.skip)return {info:{skipped:true,warning:'Uncertain trace.'}}
    return {look:{lipMap:'new',shade:'studio'},head:{},info:{warning:'Check the contact shadow.'}}
  }`
}
const bundle=await build({
  entryPoints:['src/wizard/portrait-fit.js'],bundle:true,write:false,format:'esm',
  plugins:[{name:'synthetic-portrait',setup(builder){
    builder.onLoad({filter:/\/(platform|auto-align|appearance|lips)\/[^/]+\.js$/},({path})=>{
      const contents=mocks[path.split('/').pop().slice(0,-3)]
      if(contents)return {contents}
    })
  }}]
})
const {fitPortrait}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'))

function fixture(t){
  const state=createWizard(),controller=new AbortController()
  state.started=true
  state.nodes.previews.status='approved'
  state.nodes.head.status='working'
  for(const id of ['face-front','hair-front','face-side','template']){
    state.images[id]={id}
    state.nodes.previews.outputs[id]=id
  }
  for(const id of ['portrait','profile','unrelated'])state.images[id]={id}
  state.nodes.ideation.messages.push({role:'user',images:['portrait','profile']})
  const ctx={
    s:{engine:'epic',attachments:{faceReferenceFront:{id:'existing',x:27}},pose:'keep',
      head:{teeth:{jawOpen:7},expression:'smile',rawExpression:{blink:1},values:{eyeSize:2}},
      look:{hair:'custom',showHair:true,shade:'clay',eyeColor:'original',lipMap:'original'}},
    motion:{},body:{triangles:[0,1,2],head:{apply:(_,h)=>({head:{anchor:new Float32Array([
      0,0,0,1,0,0,0,h.expression?.blink===.68&&h.values?.mouthWidth&&h.bad?-1:1,0
    ])}})}},stage:{render(){}},dom:{busy:{}},edits:[],draws:0,
    fitIdentity(){},snapshot(){return structuredClone(this.s)},draw(){this.draws++},
    async task(label,run){
      this.loading=true
      try{return await run()}finally{this.loading=false;this.afterSolve?.()}
    },
    edit(write,phase,options){
      this.edits.push({phase,options,before:this.snapshot()})
      write(this.s)
    }
  }
  globalThis.Image=class{async decode(){}}
  globalThis.window=new EventTarget()
  globalThis.document={createElement:()=>({append(){}})}
  t.after(()=>{delete globalThis.Image;delete globalThis.document;delete globalThis.window})
  return {ctx,state,stage:'skin',imageUrl:id=>'blob:'+id,controller,signal:controller.signal}
}

test('each stage commits once, leaving references, pose, expression, hair and shading intact',async t=>{
  const opts=fixture(t),{ctx}=opts
  for(const [stage,look,head] of [
    ['complexion',{skin:'blob:face-front'}],
    ['skin',{skin:'blob:portrait',eyeColor:'new'}],
    ['lighting',{keyPower:65}],
    ['brows',{browColor:'new'},{anatomy:{left:{hairPeak:8}}}],
    ['eyes',{},{values:{eyeSize:4},anatomy:{left:{irisHeight:7}}}],
    ['lips',{lipMap:'new'}],
    ['lip-shape',{},{values:{eyeSize:4,mouthWidth:7}}]
  ]){
    const before=ctx.snapshot(),count=ctx.edits.length
    const message=await fitPortrait({...opts,stage,imageId:stage==='skin'?'portrait':undefined})
    assert.match(message,/Undo to restore/)
    if(stage==='lips')assert.match(message,/contact shadow/)
    if(stage==='eyes')assert.match(message,/iris/)
    assert.equal(ctx.edits.length,count+1)
    assert.equal(ctx.edits.at(-1).phase,'commit')
    assert.deepEqual(ctx.edits.at(-1).before,before)
    assert.deepEqual(ctx.s,{...before,look:{...before.look,...look},head:{...before.head,...head}})
  }
  assert.equal(ctx.draws,7)
})

test('declined fits report a reason and do not create undo history',async t=>{
  const opts=fixture(t)
  Object.assign(opts.ctx.s.look,{browDensity:0,skip:true})
  assert.match(await fitPortrait({...opts,stage:'brows'}),/^Unchanged · Brows hidden/)
  assert.match(await fitPortrait({...opts,stage:'lips'}),/^Unchanged · Uncertain trace/)
  assert.equal(opts.ctx.edits.length,0)
})

test('abort, Escape and concurrent changes restore the viewport and prevent stale writes',async t=>{
  const opts=fixture(t),{ctx}=opts
  ctx.afterSolve=()=>{ctx.s.pose='external edit'}
  await assert.rejects(fitPortrait({...opts,stage:'eyes'}),/project changed/)
  ctx.afterSolve=null
  await assert.rejects(fitPortrait({...opts,onProgress(){
    window.dispatchEvent(Object.assign(new Event('keydown'),{key:'Escape'}))
  }}),{name:'AbortError'})
  ctx.afterSolve=()=>opts.controller.abort()
  await assert.rejects(fitPortrait({...opts,stage:'lips'}),{name:'AbortError'})
  assert.equal(ctx.edits.length,0)
  assert.equal(ctx.draws,3)
  assert.equal(ctx.s.pose,'external edit')
  assert.equal(ctx.s.look.lipMap,'original')
})

test('only available local frontal portraits on an editable active project can be fitted',async t=>{
  const opts=fixture(t),{ctx}=opts
  for(const imageId of ['face-side','template','unrelated','unknown'])
    await assert.rejects(fitPortrait({...opts,imageId}),/front portrait/)
  await assert.rejects(fitPortrait({...opts,imageId:'profile'}),/both eyes/)
  await assert.rejects(fitPortrait({...opts,imageUrl:()=>'/external'}),/unavailable/)
  await assert.rejects(fitPortrait({...opts,stage:'lip-tone'}),/stage/)
  ctx.s.look.creatorMaterials={enabled:true}
  await assert.rejects(fitPortrait(opts),/inheritance/)
  ctx.s.rig={}
  await assert.rejects(fitPortrait(opts),/unrigged/)
  opts.state.paused=true
  await assert.rejects(fitPortrait(opts),/resume/)
  assert.equal(ctx.edits.length,0)
})

test('a lip shape that folds during a partial blink preserves the entire project',async t=>{
  const opts=fixture(t)
  opts.ctx.s.head.bad=true
  const before=opts.ctx.snapshot()
  assert.match(await fitPortrait({...opts,stage:'lip-shape'}),/failed motion/)
  assert.deepEqual(opts.ctx.s,before)
  assert.equal(opts.ctx.edits.length,0)
})
