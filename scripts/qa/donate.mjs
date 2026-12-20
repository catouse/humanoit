// Run with node scripts/qa/donate.mjs. Local server and synthetic checkout only.
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {chromium} from 'playwright-core'
import {webServer} from '../../deploy/web.mjs'

const cents=[],errors=[]
const checkout='https://checkout.stripe.com/test'
const server=webServer(undefined,{
  secretKey:'synthetic',request:async(_,init)=>{
    cents.push(init.body.get('line_items[0][price_data][unit_amount]'))
    return Response.json({url:checkout})
  }
})
server.listen(0,'127.0.0.1')
await once(server,'listening')
const origin='http://127.0.0.1:'+server.address().port
const browser=await chromium.launch({channel:'chrome'})
try{
  for(const javaScriptEnabled of [true,false]){
    const page=await browser.newPage({javaScriptEnabled,viewport:{width:320,height:640}})
    page.on('pageerror',e=>errors.push(e.message))
    await page.route('**/*',route=>{
      const url=route.request().url()
      if(url===checkout)return route.fulfill({status:200,body:'Synthetic checkout'})
      return new URL(url).origin===origin?route.continue():route.abort()
    })
    await page.goto(origin+'/donate')
    const field=page.getByRole('textbox',{name:'One-time donation amount (USD)'})
    const submit=page.locator('button[type=submit]')
    if(javaScriptEnabled){
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),320)
      assert.equal((await submit.textContent()).trim(),'Continue with $5.00')
      await page.getByRole('button',{name:'$10',exact:true}).click()
      assert.equal(await field.inputValue(),'10')
      await field.fill('5,000')
      await page.getByRole('button',{name:'Use $5.00',exact:true}).click({timeout:1600})
      assert.equal(await field.inputValue(),'5.00')
      await field.fill('1,000')
      await page.getByRole('button',{name:'Use $1,000.00'}).click()
      assert.equal(await field.inputValue(),'1000')
      assert.equal(cents.length,0)
      await field.fill('0,35$')
      await submit.click()
      await page.getByRole('alert').waitFor()
      assert.equal(await field.inputValue(),'0,35$')
      assert.equal(cents.length,0)
    }
    await field.fill('5,50 $')
    if(javaScriptEnabled)assert.equal((await submit.textContent()).trim(),'Continue with $5.50')
    await submit.click()
    await page.waitForURL(checkout)
    await page.close()
  }
  assert.deepEqual(cents,['550','550'])
  assert.deepEqual(errors,[])
}finally{
  await browser.close()
  server.close()
}
