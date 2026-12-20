// Exercise the existing editor, including background measurement workers.
// Equipment from a local install cannot satisfy these requests. A private
// character profile is still required and is inventoried separately.
import assert from 'node:assert/strict'
import {chromium} from 'playwright-core'
import {componentRoute} from '../../src/character/components.js'
import {requiredKeys} from '../../services/character-catalog.mjs'

const isolated=process.argv.includes('--isolated')
const port=process.argv[2]??'5996'
assert.match(port,/^\d{4,5}$/)
const origin='http://127.0.0.1:'+port
// Probe separately from editor traffic. These reads must fail even when
// installed packages happen to be available on the development machine.
for(const path of ['/api/humanoit/packages','/api/humanoit/packages/character',
  '/api/humanoit/epic-tables','/api/humanoit/athletic-body',...(isolated?['/footsie2/fit.bin']:['/footsie2/binding.json']),
  componentRoute+'body.v8',...(isolated?['body','face','skinning','pose','fitting'].map(id=>componentRoute+id+'.hcs'):[]),...requiredKeys.filter(k=>k.startsWith('Runtime/')&&!k.startsWith('Runtime/studio/')).map(k=>k.slice(7))]){
  const r=await fetch(origin+path,{method:'HEAD',headers:{Accept:'application/json'}})
  assert.equal(r.status,404,path)
}
const browser=await chromium.launch({channel:'chrome'})
try{
  const page=await browser.newPage({viewport:{width:1440,height:960},serviceWorkers:'block'})
  const errors=[],requests=new Set()
  page.on('pageerror',err=>errors.push(err.message))
  page.on('response',r=>{
    if(!r.ok())errors.push(r.status()+' '+new URL(r.url()).pathname)
  })
  await page.route('**/*',route=>{
    const req=route.request(),u=new URL(req.url()),path=u.pathname
    if(u.origin!==origin||!['GET','HEAD'].includes(req.method())||
       path.startsWith('/api/humanoit/')&&!path.startsWith(componentRoute)){
      errors.push('Unexpected request '+req.method()+' '+path)
      return route.abort()
    }
    requests.add(path)
    return route.continue()
  })
  await page.goto(origin+'/editor',{waitUntil:'domcontentloaded'})
  async function change(tab,label){
    await page.getByText(tab,{exact:true}).first().click()
    const slider=page.locator('input[type="range"][aria-label="'+label+'"]')
    await slider.evaluate(el=>{
      for(let parent=el.parentElement;parent;parent=parent.parentElement)if(parent.tagName==='DETAILS')parent.open=true
    })
    const before=Number(await slider.inputValue())
    await slider.scrollIntoViewIfNeeded()
    const bounds=await slider.boundingBox()
    assert.ok(bounds?.width>10,label)
    const x=bounds.x+.6*bounds.width,y=bounds.y+bounds.height/2
    await page.mouse.move(x,y)
    await page.mouse.down()
    await page.mouse.move(x+.1*bounds.width,y,{steps:6})
    await page.mouse.up()
    await page.waitForTimeout(500)
    const after=Number(await slider.inputValue())
    console.log(label,before,after)
    assert.ok(Number.isFinite(after)&&Math.abs(before-after)>.01,label)
  }
  await change('Body','Height')
  await change('Body','Shoulder to Apex')
  await change('Face','Proportions Face width')
  await page.getByText('Expression',{exact:true}).first().click()
  const smile=page.locator('button[data-id="smile"]').first()
  await smile.click()
  await page.locator('button[data-id="smile"][aria-pressed="true"]').first().waitFor({timeout:5000})
  await page.waitForTimeout(700)
  assert.ok(await page.locator('canvas').count())
  const files=[...requests].filter(x=>x.startsWith(componentRoute)).map(x=>x.slice(componentRoute.length))
  console.log('Private files',files)
  const maps=[...requests].filter(x=>requiredKeys.includes('Runtime'+x)).sort()
  assert.deepEqual(maps,['/studio/epic.ao','/studio/epic.skin'])
  console.log('Profile-generated shading',maps)
  assert.deepEqual(errors,[])
  for(const id of ['body','face','pose','skinning']){
    assert.ok(files.includes(id+'.student')&&files.includes(id+'.hcs')!==isolated,id)
  }
  if(isolated)assert.ok(files.includes('model.json')&&files.includes('calibration.bin')&&!files.some(x=>x.endsWith('.hcs')))
  assert.ok(!files.some(x=>/\.(v8|f32)$/.test(x)))
  assert.ok(!requests.has('/presets/regions-v1.bin'))
  console.log('Editor interactions passed using private model and support files.')
}finally{await browser.close()}
