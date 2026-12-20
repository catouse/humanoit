// COMPANION_BROWSER=1 node --test tests/companion/package-update.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import {build} from 'esbuild'
import {chromium} from 'playwright-core'

if(process.env.COMPANION_BROWSER==='1')test('only rejected face and rig revisions offer a Companion update, with explicit retry',async t=>{
  const bundle=await build({
    stdin:{resolveDir:process.cwd(),contents:`
      export {characterSetup} from './src/app/character-setup.js'
      export {installCompanion} from './src/platform/companion.js'
      export {companion} from './src/platform/web/companion.js'
      export {characterBase,characterPackages} from './services/character-catalog.mjs'
      export {managed} from './services/package-catalog.mjs'
      export {libraryItems,libraryStatusRoute} from './services/content-catalog.mjs'
    `},
    define:{'import.meta.env.MODE':'"web"','import.meta.env.BASE_URL':'"/"'},loader:{'.css':'empty'},
    format:'iife',globalName:'setup',bundle:true,write:false
  })
  const browser=await chromium.launch({channel:'chrome'})
  t.after(()=>browser.close())
  const page=await browser.newPage()
  page.setDefaultTimeout(5000)
  await page.route('**/*',route=>route.request().url()==='https://editor.test/'?
    route.fulfill({contentType:'text/html',body:'<title>Setup</title>'}):route.abort())
  await page.goto('https://editor.test/')
  await page.addScriptTag({content:bundle.outputFiles[0].text})
  await page.evaluate(()=>{
    const {characterPackages,characterBase,managed,libraryItems,libraryStatusRoute}=setup
    const groups=Object.values(characterPackages)
    window.posts=[]
    window.manifests=0
    window.checks=0
    window.fetch=async url=>{
      if(url!=='/companion/manifest.json')throw Error('Unexpected request')
      manifests++
      return Response.json({protocol:1,downloads:[{platform:'cli',arch:'any',size:1000,
        file:'humanoit-companion-cli-aaaaaaaaaaaaaaaa.zip',sha256:'a'.repeat(64),installerSha256:'b'.repeat(64)}]})
    }
    Object.defineProperty(navigator,'clipboard',{value:{writeText(value){window.copied=value}}})
    setup.installCompanion({
      connected:true,services:{packages:{library:1,tools:true}},ensure:()=>true,
      installer:setup.companion.installer,checkNative(){checks++},
      request(key,url,options){
        if(url===characterBase)return Response.json({installed:Object.keys(managed),
          present:groups.filter(item=>item.id!==window.missing).flatMap(item=>item.outputs)})
        if(url===libraryStatusRoute){
          const item=libraryItems.find(item=>item.revision===options.headers['X-Humanoit'])
          if(window.pendingFeet?.has(item.id))return Response.json({installed:false})
          return Response.json({installed:true,bytes:item.bytes})
        }
        const item=characterPackages[window.missing]??libraryItems.find(i=>i.revision===options.headers['X-Humanoit'])
        if(url!==item.route||options.method!=='POST'||options.headers['X-Humanoit']!==item.revision)
          throw Error('Unexpected transfer')
        posts.push(item.id)
        if(window.failure)return Response.json({error:failure},{status:400})
        window.pendingFeet?.delete(item.id)
        window.missing=null
        return new Response(JSON.stringify({verified:true,bytes:item.bytes})+'\n',{headers:{'Content-Type':'application/x-ndjson'}})
      }
    })
  })
  const dialog=page.getByRole('dialog',{name:'Editor files'})
  const button=name=>dialog.getByRole('button',{name,exact:true})
  const start=(id,error)=>page.evaluate(([id,error])=>{
    window.missing=id
    window.failure=error
    window.result=setup.characterSetup({startup:true})
  },[id,error])
  const rejection='Review the current package terms first.'
  for(const [id,error] of [['body',rejection],['head','Package requests must have an empty body.']]){
    await start(id,error)
    await button('Download').click()
    await dialog.getByText(/Could not start the download/).waitFor()
    assert.equal(await button('Copy update command').count(),0)
    await button('Close').click()
    await page.evaluate(()=>window.result)
  }
  assert.equal(await page.evaluate(()=>manifests),0)
  for(const id of ['head','rig']){
    await start(id,rejection)
    await button('Download').click()
    await dialog.getByText('Companion update required').waitFor()
    await button('Copy update command').click()
    assert.match(await page.evaluate(()=>copied),/https:\/\/editor\.test\/companion\/humanoit-companion-cli-a{16}\.zip/)
    assert.equal(await button('Download').isVisible(),false)
    const before=await page.evaluate(()=>{window.failure=null;return posts.length})
    await button('Check again').click()
    await button('Download').waitFor()
    assert.equal(await button('Copy update command').count(),0)
    assert.equal(await page.evaluate(()=>posts.length),before)
    await button('Download').click()
    assert.equal((await page.evaluate(()=>window.result)).ready,true)
  }
  assert.deepEqual(await page.evaluate(()=>({checks,manifests,posts})),{
    checks:2,manifests:2,posts:['body','head','head','head','rig','rig']
  })
  await page.evaluate(()=>{window.pendingFeet=new Set(['footsie2','footsie2-profile'])})
  await start('body',null)
  await dialog.getByText('Footsie 2 · Standing study',{exact:true}).waitFor()
  await dialog.getByText('Footsie 2 · Fitted identity',{exact:true}).waitFor()
  assert.equal(await page.evaluate(()=>posts.length),6)
  await button('Download').click()
  assert.equal(await page.evaluate(()=>window.result.then(r=>r.ready)),true)
  assert.deepEqual(await page.evaluate(()=>posts.slice(6)),['body','footsie2','footsie2-profile'])
})
