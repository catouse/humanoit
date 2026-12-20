// Run against a private Petite preview. A fresh browser context owns the cache.
import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
import files from '../../services/pack-files.json' with {type:'json'}
import {libraryItems} from '../../services/content-catalog.mjs'

const origin='http://127.0.0.1:'+(process.argv[2]||6002)
const browser=await chromium.launch({channel:'chrome'})
try{
  const context=await browser.newContext({viewport:{width:1500,height:950},serviceWorkers:'block'})
  const errors=[],objects=[],items=new Map(libraryItems.map(item=>[item.id,item]))
  const key=(id,index=0)=>files[items.get(id).keys[index]].sha256
  const previews=[items.get('lexi').preview.sha256,key('shadow-blonde')]
  let offline=false
  await context.route('**/*',async route=>{
    const {origin:site,pathname}=new URL(route.request().url())
    if(site!==origin||pathname.startsWith('/api/humanoit/packages')){
      errors.push(pathname)
      return route.abort()
    }
    if(pathname.startsWith('/library/')){
      const digest=pathname.slice(9)
      objects.push(digest)
      if(offline)return route.abort()
      if(digest===key('lexi'))await new Promise(r=>setTimeout(r,750))
    }
    return route.continue()
  })
  for(const warm of [false,true]){
    offline=warm
    objects.length=0
    const page=await context.newPage()
    page.setDefaultTimeout(20000)
    page.on('pageerror',err=>errors.push(err.message))
    const button=name=>page.getByRole('button',{name,exact:true})
    await page.goto(origin+'/editor?qa=1&preset=asian&motion=off',{waitUntil:'domcontentloaded'})
    await page.waitForFunction(()=>window.humanoit?.model&&!humanoit.loading&&document.documentElement.dataset.ready==='true')
    assert.deepEqual(objects,[])
    await button('Face').click()
    const face=name=>button('Use face · '+name)
    await face('Lexi').locator('img').waitFor()
    await face('Sora 05').locator('img').waitFor()
    assert.deepEqual(objects,warm?[]:previews.slice(0,1))
    for(const name of ['Lexi','Sora 05']){
      await face(name).click()
      if(!warm&&name==='Lexi')await page.locator('.library-download').waitFor()
      await page.locator('[aria-label="Use face · '+name+'"][aria-pressed="true"]').waitFor()
      console.log(warm?'Cached':'Downloaded',name)
    }
    await button('Hair').click()
    const hair=button('Apply Shadow Blonde · Layered Waves')
    await hair.locator('img').waitFor()
    assert.ok(!objects.includes(key('shadow-blonde',1)))
    await hair.click()
    await page.waitForFunction(()=>humanoit.s.look.groom?.libraryId==='library:shadow-blonde')
    console.log('Hairstyle applied')
    await button('Style').click()
    const select=page.getByLabel('Skin library',{exact:true})
    await select.waitFor()
    assert.ok(!objects.includes(key('porcelain')))
    await select.selectOption('porcelain')
    await page.waitForFunction(()=>humanoit.s.look.skinLibrary==='porcelain')
    await page.evaluate(()=>humanoit.stage.figure.surface.library.ready())
    console.log('Porcelain applied')
    await button('Feet').click()
    const apply=page.getByRole('button',{name:/Apply Footsie 2 to both feet/i})
    await apply.click()
    await page.locator('[aria-label^="Apply Footsie 2"][aria-pressed="true"]').waitFor()
    if(warm)assert.deepEqual(objects,[])
    else{
      for(const id of ['lexi','sora-05','shadow-blonde','porcelain']){
        for(const k of items.get(id).keys)assert.ok(objects.includes(files[k].sha256),k)
      }
      assert.equal(objects.length,new Set(objects).size)
    }
    assert.deepEqual(errors,[])
    console.log('Both feet applied. Library requests:',objects.length)
    await page.close()
  }
}finally{await browser.close()}
