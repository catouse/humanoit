// Use an isolated, disposable browser profile. No workspace documents or
// user-owned hairstyles are opened, saved or required by this check.
import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
import {viewportControls} from './material-mode.mjs'

const browser=await chromium.launch({channel:'chrome'})
try{
  const page=await browser.newPage({viewport:{width:1650,height:960},reducedMotion:'reduce'})
  page.setDefaultTimeout(90000)
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
  const url=new URL('editor.html?qa=1&preset=anime&tab=Body&tool=Params&motion=off',process.env.HUMANOIT_URL||'http://127.0.0.1:5848/')
  const ready=()=>page.waitForFunction(()=>window.humanoit?.model&&!humanoit.loading&&document.documentElement.dataset.ready==='true',null,{timeout:180000})
  const button=(name,root=page)=>root.getByRole('button',{name,exact:true})
  const {selectMode,selectFill}=viewportControls(page)
  const check=(preset,renderer,rig)=>page.waitForFunction(([id,fill,active])=>{
    const {s,stage,loading}=humanoit
    return !loading&&s.preset===id&&s.look.shade==='studio'&&stage.pipeline.id===fill&&
      !!stage.figure.animeFaceActive===active
  },[preset,renderer,rig])
  const outfit=()=>page.evaluate(()=>{
    const {wardrobe,pose,angles,digits,look:{groom,hairColor}}=humanoit.s
    return JSON.stringify([pose,angles,digits,wardrobe.items.map(item=>item.type),groom.cut,hairColor])
  })
  await page.goto(url.href,{waitUntil:'domcontentloaded'})
  await ready()
  await check('anime','anime',true)
  if(process.argv.includes('--isolated')){
    assert.deepEqual(await page.evaluate(()=>{
      const {cut,libraryId,renderMode}=humanoit.s.look.groom
      return [cut,libraryId,renderMode]
    }),['custom','library:shadow-blonde','strands'])
    console.log('Verified the Shadow Blonde groom')
  }
  const start=await outfit()
  assert.deepEqual(await page.evaluate(()=>{
    const {s}=humanoit
    return [s.look.clothing,s.look.showHair,s.look.hair,s.pose,s.detail.proportions.head,s.digits.palmWidth]
  }),[true,true,'studio','relaxed',17.5,-14])
  console.log('Opened Anime from its starter URL')

  await button('Face').click()
  const face=id=>button('Use face · '+id)
  await face('Anime').waitFor()
  assert.equal(await face('Anime').getAttribute('aria-pressed'),'true')
  await face('Anime').locator('img').evaluate(img=>img.decode())
  await face('Neutral').click()
  await check('anime','realistic',false)
  await face('Anime').click()
  await check('anime','anime',true)
  assert.equal(await outfit(),start)
  await selectFill('Realistic')
  await check('anime','realistic',false)
  assert.equal(await face('Anime').getAttribute('aria-pressed'),'true')
  await page.evaluate(()=>humanoit.travel(-1))
  await check('anime','anime',true)
  await page.evaluate(()=>humanoit.travel(1))
  await check('anime','realistic',false)
  await face('Anime').click()
  await check('anime','anime',true)

  await button('Save current').click()
  const modal=page.getByRole('dialog',{name:'Save face'})
  await modal.getByLabel('Face name').fill('Illustrated portrait')
  await button('This project',modal).click()
  await button('Save face',modal).click()
  await face('Illustrated portrait').waitFor()
  await face('Illustrated portrait').locator('img').evaluate(img=>img.decode())
  await face('Neutral').click()
  await check('anime','realistic',false)
  await face('Illustrated portrait').click()
  await check('anime','anime',true)
  console.log('Face library, saved portrait, fill override and undo passed')

  await selectFill('Realistic')
  await check('anime','realistic',false)
  await page.evaluate(()=>humanoit.save(true))
  await page.waitForFunction(()=>!!humanoit.saveId&&!humanoit.loading)
  await page.reload({waitUntil:'domcontentloaded'})
  await ready()
  await check('anime','realistic',false)
  assert.equal(await outfit(),start)
  assert.deepEqual(await page.evaluate(()=>{
    const {look,faceLibrary}=humanoit.s
    return [look.animeFace,faceLibrary[0].recommendedFill]
  }),[true,'anime'])
  console.log('Reopening a browser save kept the manual renderer')

  const card=id=>page.locator('.preset[data-key="'+id+'"]')
  async function presets(){
    if(!await card('anime').isVisible())await button('Presets').click()
    await card('anime').waitFor()
    await card('anime').locator('img').evaluate(img=>img.decode())
  }
  await selectMode('Wireframe')
  await presets()
  await card('asian').click()
  await check('asian','realistic',false)
  const previous=await page.evaluate(()=>[humanoit.s.wardrobe.items.map(i=>i.type),humanoit.s.pose,humanoit.s.look.hair])
  await presets()
  await card('anime').hover()
  await button('Anime options').click()
  await page.getByRole('menuitem',{name:'Apply body only',exact:true}).click()
  await check('anime','anime',false)
  assert.deepEqual(await page.evaluate(()=>[humanoit.s.wardrobe.items.map(i=>i.type),humanoit.s.pose,humanoit.s.look.hair]),previous)
  await page.evaluate(()=>humanoit.travel(-1))
  await check('asian','realistic',false)
  await presets()
  await card('anime').click()
  await check('anime','anime',true)
  assert.equal(await outfit(),start)
  console.log('Both starter cards, body only, undo, wardrobe and original pose passed')

  await selectFill('Realistic')
  await check('anime','realistic',false)
  await button('Open project').click()
  await button('Explore Templates').click()
  const template=page.locator('.pg-welcome-project-row').filter({has:page.getByText('Anime',{exact:true})})
  await template.locator('img').evaluate(img=>img.decode())
  await template.click()
  await check('anime','anime',true)
  assert.equal(await outfit(),start)
  assert.deepEqual(errors,[])
  console.log('Explore Templates restored Anime and the complete outfit')
}finally{await browser.close()}
