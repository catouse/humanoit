// Exercise the toolbar button with the editor's no-referrer policy.
// Only the payment provider is simulated. No real Checkout Sessions are created.
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {build} from 'esbuild'
import {chromium,firefox,webkit} from 'playwright-core'
import {webServer} from '../../deploy/web.mjs'

const checkout='https://checkout.stripe.com/test'
const {outputFiles}=await build({
  stdin:{resolveDir:process.cwd(),contents:`
    import {coffeeButton} from './src/app/nixie/coffee.js'
    document.body.append(coffeeButton())
  `},
  bundle:true,write:false,format:'esm',loader:{'.css':'empty'},define:{'import.meta.env':'{"MODE":"web"}'}
})
const amounts=[]
const server=webServer(undefined,{secretKey:'synthetic',request:async(_,init)=>{
  amounts.push(init.body.get('line_items[0][price_data][unit_amount]'))
  return Response.json({url:checkout})
}})
const requests=[]
server.on('request',req=>{
  if(req.url==='/coffee/checkout')requests.push(req.headers)
})
server.listen(0,'127.0.0.1')
await once(server,'listening')
const origin='http://127.0.0.1:'+server.address().port
try{
  for(const type of [firefox,chromium,webkit]){
    const browser=await type.launch(type===chromium?{channel:'chrome'}:{})
    try{
      const context=await browser.newContext()
      await context.route(checkout,route=>route.fulfill({body:'Synthetic checkout'}))
      const page=await context.newPage()
      await page.route(origin+'/editor',route=>route.fulfill({contentType:'text/html',
        headers:{'Referrer-Policy':'no-referrer'},body:'<!doctype html><body></body>'}))
      await page.goto(origin+'/editor')
      await page.addScriptTag({type:'module',content:outputFiles[0].text})
      await page.getByRole('button',{name:'Buy us coffee'}).click()
      const popup=context.waitForEvent('page')
      const response=page.waitForResponse(origin+'/coffee/checkout')
      await page.getByRole('button',{name:'Continue to Stripe'}).click()
      assert.equal((await response).status(),200,type.name()+' checkout')
      const headers=requests.shift()
      assert.equal(headers.origin,origin)
      assert.equal(headers.referer,undefined)
      assert.deepEqual(amounts.splice(0),['1000'])
      await (await popup).waitForURL(checkout)

      await page.getByRole('button',{name:'Buy us coffee'}).click()
      const custom=context.waitForEvent('page')
      await page.getByRole('link',{name:'Donate a custom amount'}).click()
      const form=await custom
      await form.locator('#amount').fill('5.75')
      await form.locator('button[type=submit]').click()
      await form.waitForURL(checkout)
      assert.deepEqual(amounts.splice(0),['575'])
      console.log(type.name(),'fixed and custom checkout passed')
    }finally{await browser.close()}
  }
}finally{server.close()}
