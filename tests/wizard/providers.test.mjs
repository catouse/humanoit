import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {tmpdir} from 'node:os'
import {mkdtemp,readFile,rm} from 'node:fs/promises'
import {join} from 'node:path'
import {createWizardService,wizardMiddleware} from '../../services/wizard.mjs'
import {capabilities} from '../../companion/main.mjs'

const front='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
const left='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFgAI/ScL1ZAAAAABJRU5ErkJggg=='
const imageRequest=()=>({requestId:randomUUID(),images:[front,left],prompt:'Standing adult in a suit',aspectRatio:'9:16'})
const scanRequest=()=>({requestId:randomUUID(),images:{front,left}})
const signal=new AbortController().signal
const task=randomUUID()
async function fixture(t){
  const dir=await mkdtemp(join(tmpdir(),'wizard-provider-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  const calls=[],env={GEMINI_API_KEY:'fake-google-key',TRIPO_API_KEY:'fake-tripo-key',integrations:{}}
  const replies=[]
  const service=()=>createWizardService(env,dir,async(url,opts)=>{
    calls.push({url,...opts})
    const data=replies.shift()
    if(!data)throw Error('Unexpected provider request')
    return data instanceof Response?data:Response.json(data)
  })
  return {dir,calls,env,replies,service}
}

test('Nano Banana submits ordered references once with local credentials and retains no images',async t=>{
  const {calls,env,replies,service,dir}=await fixture(t)
  const input=imageRequest()
  const image={mimeType:'image/png',data:front.split(',')[1]}
  replies.push({candidates:[{content:{parts:[{thought:true,inlineData:{}},{inlineData:image}]}}]})
  assert.deepEqual(await service().generate(input,signal),{image:front})
  await assert.rejects(service().generate(input,signal),/Already submitted/)
  assert.equal(calls.length,1)
  const call=calls[0]
  assert.match(call.url,/gemini-nano-banana-3:generateContent$/)
  assert.equal(call.redirect,'error')
  assert.equal(call.headers['x-goog-api-key'],env.GEMINI_API_KEY)
  const body=JSON.parse(call.body)
  assert.deepEqual(body.generationConfig.imageConfig,{imageSize:'2K',aspectRatio:'9:16'})
  assert.deepEqual(body.contents[0].parts[0],{inlineData:image})
  assert.deepEqual(body.contents[0].parts[2],{text:input.prompt})
  assert.deepEqual(Object.keys(JSON.parse(await readFile(join(dir,input.requestId+'.json')))),['digest'])
})

test('permissions, local keys, image validation and size checks precede any uploads',async t=>{
  const {env,calls,service}=await fixture(t)
  const api=service(),gen=imageRequest(),scan=scanRequest()
  env.integrations={geminiEnabled:false,tripoEnabled:false}
  await assert.rejects(api.generate(gen,signal),/Enable/)
  await assert.rejects(api.scan(scan,signal),/Enable/)
  await assert.rejects(api.poll({task},signal),/Enable/)
  env.integrations={tripoMulti:false,tripoSingle:false}
  await assert.rejects(api.scan(scan,signal),/multi-view/)
  await assert.rejects(api.scan({...scan,images:{front}},signal),/single-image/)
  env.integrations={}
  await assert.rejects(api.scan({...scan,images:{front,left:front}},signal),/different/)
  await assert.rejects(api.scan({...scan,images:{front,left:'https:\/\/example.test'}},signal),/valid PNG/)
  await assert.rejects(api.generate({...gen,images:[front,'data:image/jpeg;base64,XXXX']},signal),/valid PNG/)
  await assert.rejects(api.generate({...gen,images:Array(15).fill(front)},signal),/14/)
  await assert.rejects(api.generate({...gen,prompt:'x'.repeat(16001)},signal),/16,000/)
  await assert.rejects(api.generate({...gen,requestId:'../test'},signal),/operation ID/)
  env.GEMINI_API_KEY=env.TRIPO_API_KEY=undefined
  await assert.rejects(api.generate(gen,signal),/Gemini key/)
  await assert.rejects(api.scan(scan,signal),/Tripo key/)
  assert.equal(calls.length,0)
})

test('Tripo recovers one multi-view task across restarts and checks signed GLB downloads',async t=>{
  const {calls,replies,service,env}=await fixture(t)
  const input=scanRequest()
  replies.push({data:{file_token:'token_front'}},{data:{file_token:'token_left'}},{data:{task_id:task}})
  assert.deepEqual(await service().scan(input,signal),{task})
  assert.deepEqual(await service().scan(input,signal),{task})
  await assert.rejects(service().scan({...input,images:{front}},signal),/different request/)
  assert.equal(calls.length,3)
  assert.equal(calls[0].body.get('file').name,'front.png')
  assert.equal(calls[2].headers.Authorization,'Bearer '+env.TRIPO_API_KEY)
  assert.match(calls[2].url,/multiview-to-model$/)
  assert.deepEqual(JSON.parse(calls[2].body).inputs,[{front:'token_front'},{left:'token_left'}])
  const link=url=>({data:{status:'success',output:{model_url:url}}})
  const bytes=Buffer.from('676c54460200000014000000000000004a534f4e','hex')
  replies.push({data:{status:'running',progress:12}},link('https://localhost/model.glb'),
    link('https://cdn.tripo3d.ai/model.glb'),new Response(bytes))
  const api=service()
  assert.deepEqual(await api.poll({task},signal),{progress:12})
  await assert.rejects(api.poll({task},signal),/download host/)
  assert.deepEqual(await api.poll({task},signal),bytes)
  assert.equal(calls.at(-1).headers,undefined)
  assert.equal(calls.at(-1).redirect,'error')
  assert.equal(calls.length,7)
})

test('a completed Tripo task downloads from the production CDN without sending credentials or creating a task',async t=>{
  const {calls,replies,service}=await fixture(t)
  const link=url=>({data:{status:'success',output:{model_url:url}}})
  const host='openapi-dl.data.tripo3d.com'
  const api=service()
  for(const url of ['http://'+host+'/a','https://'+host+'.example.org/a','https://example.org@'+host+'/a',
    'https://'+host+':8080/a','https://openapi-dl.data.tripo3dXcom/a','https://unrelated.tripo3d.com/a']){
    replies.push(link(url))
    await assert.rejects(api.poll({task},signal),/download host/)
  }
  const url='https://'+host+'/a.glb?signature=private'
  const bytes=Buffer.from('676c54460200000014000000000000004a534f4e','hex')
  replies.push(link(url),new Response(bytes))
  assert.deepEqual(await api.poll({task},signal),bytes)
  assert.equal(calls.at(-1).url,url)
  assert.equal(calls.at(-1).headers,undefined)
  assert.equal(calls.at(-1).redirect,'error')
  assert.ok(calls.every(c=>!c.method||c.method==='GET'))
})

test('new head scans request detailed geometry and older paid receipts are recovered across the upgrade',async t=>{
  const {calls,replies,service}=await fixture(t)
  const input=scanRequest()
  const success=[{data:{file_token:'token_front'}},{data:{file_token:'token_left'}},{data:{task_id:task}}]
  replies.push(...success,...success)
  await service().scan(input,signal)
  assert.deepEqual(await service().scan({...input,nodeId:'head'},signal),{task})
  assert.equal(calls.length,3)
  assert.equal(JSON.parse(calls[2].body).geometry_quality,'standard')
  await service().scan({...scanRequest(),nodeId:'head'},signal)
  const body=JSON.parse(calls[5].body)
  assert.equal(body.geometry_quality,'detailed')
  assert.equal(body.face_limit,5000000)
  assert.equal(body.export_uv,false)
  assert.equal(body.texture,false)
  assert.equal(body.pbr,false)
})

test('provider errors cannot expose secrets or trigger duplicate billing',async t=>{
  const {calls,replies,service}=await fixture(t)
  const input={requestId:randomUUID(),images:{front}}
  replies.push({data:{file_token:'token_front'}},new Response('sensitive text',{status:403}))
  await assert.rejects(service().scan(input,signal),/^Error: Check your Tripo key and provider access\.$/)
  assert.match(calls[1].url,/image-to-model$/)
  assert.equal(JSON.parse(calls[1].body).input,'token_front')
  await assert.rejects(service().scan(input,signal),/Already submitted/)
  assert.equal(calls.length,2)
})

test('wizard middleware accepts only the local origin, exact JSON paths and wizard header',async t=>{
  assert.deepEqual(await capabilities('wizard'),{wizard:{available:true,api:1}})
  const server=createServer(wizardMiddleware({generate:async()=>({image:front}),poll:async()=>Buffer.alloc(10)}))
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>server.close())
  const origin='http://127.0.0.1:'+server.address().port
  const send=(route,headers={},body='{}')=>fetch(origin+route,{method:'POST',body,headers:{
    origin,'Content-Type':'application/json','X-Humanoit':'wizard',...headers}})
  assert.equal((await send('/generate',{origin:'https://example.test'})).status,403)
  assert.equal((await send('/generate',{'X-Humanoit':'settings'})).status,403)
  assert.equal((await send('/generate?other')).status,400)
  assert.equal((await send('/poll',{},'x'.repeat(513))).status,413)
  assert.equal((await send('/poll')).headers.get('content-type'),'model/gltf-binary')
  assert.deepEqual(await (await send('/generate')).json(),{image:front})
})

test('failed preflight upload can resume with the same request ID before any paid submit',async t=>{
  const {calls,replies,service}=await fixture(t)
  const input={requestId:randomUUID(),images:{front}}
  replies.push(new Response(null,{status:429}),{data:{file_token:'token_front'}},{data:{task_id:task}})
  await assert.rejects(service().scan(input,signal),/quota/)
  assert.deepEqual(await service().scan(input,signal),{task})
  assert.deepEqual(await service().scan(input,signal),{task})
  assert.equal(calls.filter(c=>c.url.endsWith('image-to-model')).length,1)
})
