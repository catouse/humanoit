import assert from 'node:assert/strict'
import {createHmac,randomUUID} from 'node:crypto'
import {once} from 'node:events'
import test from 'node:test'
import {webServer} from '../../deploy/web.mjs'

const checkoutURL='https://checkout.stripe.com/c/pay/synthetic'
const site='https://humanoit.dev'
async function fixture(t,options={}){
  const calls=[]
  const server=webServer(undefined,{
    secretKey:'synthetic',siteOrigin:site,webhookSecret:'',token:'',
    request:async(url,init)=>{
      calls.push({url,...init})
      return Response.json({url:checkoutURL})
    },...options
  })
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>server.close())
  const origin='http://127.0.0.1:'+server.address().port
  const send=(path,init)=>fetch(origin+'/coffee/'+path,init)
  const checkout=(data,headers={})=>send('checkout',{method:'POST',
    headers:{'Content-Type':'application/json',Origin:origin,...headers},
    body:typeof data==='string'?data:JSON.stringify(data)})
  return {calls,origin,send,checkout}
}

test('coffee is optional, server-only and never handles other host routes',async t=>{
  const {send,checkout,calls,origin}=await fixture(t,{secretKey:''})
  const config=await send('config')
  assert.equal((await config.json()).enabled,false)
  assert.equal(config.headers.get('cache-control'),'no-store')
  assert.equal((await checkout({tier:'latte'})).status,503)
  assert.equal((await send('webhook',{method:'POST'})).status,503)
  assert.equal((await send('checkout')).status,405)
  assert.equal((await send('unknown')).status,404)
  assert.equal((await fetch(origin+'/deploy/coffee.mjs')).status,404)
  assert.equal((await fetch(origin+'/api/humanoit/projects',{method:'POST'})).status,405)
  assert.equal(calls.length,0)
})

test('Humanoit tiers, fixed USD prices and metadata on both Stripe objects',async t=>{
  const {checkout,calls,send,origin}=await fixture(t)
  const config=await (await send('config')).json()
  assert.equal(config.enabled,true)
  assert(!JSON.stringify(config).includes('synthetic'))
  assert.deepEqual(config.tiers.map(({id,amount,display})=>[id,amount,display]),
    [['espresso',500,'$5'],['latte',1000,'$10'],['thanks',7900,'$79']])
  assert.equal(config.tiers[2].label,'A big thank-you')
  assert.equal(config.tiers[2].note,'I love what you’re building')
  for(const {id,amount,label} of config.tiers){
    const source=id==='latte'?origin:site
    const response=await checkout({tier:id,amount:1,currency:'eur',returnPath:'//elsewhere.invalid',app:'nixiefx'},
      {Origin:source})
    assert.deepEqual(await response.json(),{ok:true,url:checkoutURL})
    const call=calls.shift()
    assert.equal(call.url,'https://api.stripe.com/v1/checkout/sessions')
    assert.equal(call.method,'POST')
    assert.equal(call.headers.Authorization,'Bearer synthetic')
    assert.equal(call.redirect,'error')
    const form=Object.fromEntries(call.body)
    assert.equal(form.mode,'payment')
    assert.equal(form.submit_type,'donate')
    assert.equal(form['line_items[0][price_data][currency]'],'usd')
    assert.equal(form['line_items[0][price_data][unit_amount]'],String(amount))
    assert.equal(form['line_items[0][price_data][product_data][name]'],'Humanoit coffee — '+label)
    assert.equal(form.success_url,source+'/?coffee=thanks&tier='+id)
    assert.equal(form.cancel_url,source+'/?coffee=cancelled')
    for(const prefix of ['metadata','payment_intent_data[metadata]']){
      assert.equal(form[prefix+'[app]'],'humanoit')
      assert.equal(form[prefix+'[kind]'],'coffee')
      assert.equal(form[prefix+'[tier]'],id)
      assert.equal(form[prefix+'[analytics_checkout_id]'],form['metadata[analytics_checkout_id]'])
    }
  }
})

test('reject forged origins, non-JSON, unknown sizes and oversized input before Stripe',async t=>{
  const {checkout,calls}=await fixture(t)
  const order={tier:'thanks'}
  for(const Origin of ['null','https://humanoit.dev.other.invalid','http://localhost:1','https://nixiefx.com'])
    assert.equal((await checkout(order,{Origin})).status,403)
  assert.equal((await checkout(order,{'Content-Type':'text/plain'})).status,415)
  for(const data of [{tier:'other'},'broken','x'.repeat(4097),{tier:['latte']}])
    assert.equal((await checkout(data)).status,400)
  assert.equal(calls.length,0)
})

test('redact upstream failures, reject unexpected redirects and limit repeated attempts',async t=>{
  let count=0
  const {checkout}=await fixture(t,{request:async()=>{
    if(++count===1)throw Error('sensitive detail')
    if(count===2)return Response.json({error:'sensitive detail'},{status:403})
    return Response.json({url:'https://checkout.stripe.com.untrusted.invalid/sensitive'})
  }})
  for(let i=0;i<13;i++){
    const response=await checkout({tier:'latte'})
    assert.equal(response.status,i===12?429:502)
    assert.doesNotMatch(await response.text(),/sensitive|synthetic/)
  }
  assert.equal(count,12)
})

test('signed paid Humanoit events only, with no payer data or duplicate event IDs on retries',async t=>{
  const webhookSecret='synthetic-webhook'
  const {calls,send}=await fixture(t,{webhookSecret,token:'synthetic-token'})
  const id=randomUUID()
  const coffee={app:'humanoit',kind:'coffee',tier:'latte',analytics_checkout_id:id}
  const paid={payment_status:'paid',amount_total:1000,currency:'usd',metadata:coffee,customer_details:{email:'private@example.org'}}
  const now=Math.floor(Date.now()/1000)
  async function webhook(change={},type='checkout.session.completed',time=now,secret=webhookSecret){
    const body=JSON.stringify({type,data:{object:{...paid,...change}}})
    const signature=createHmac('sha256',secret).update(time+'.'+body).digest('hex')
    return (await send('webhook',{method:'POST',body,headers:{'stripe-signature':'t='+time+',v1='+signature}})).status
  }
  assert.equal(await webhook({},undefined,now,'bad'),400)
  assert.equal(await webhook({},undefined,now-600),400)
  for(const change of [{metadata:{...coffee,app:'nixiefx'}},{metadata:{...coffee,kind:'other'}},
    {payment_status:'unpaid'},{amount_total:1},{currency:'eur'}])assert.equal(await webhook(change),200)
  assert.equal(await webhook({},'other'),200)
  assert.equal(calls.length,0)
  const custom={...coffee,tier:'custom',analytics_checkout_id:randomUUID()}
  assert.equal(await webhook({metadata:custom,amount_total:1}),200)
  assert.equal(calls.length,0)
  assert.equal(await webhook({metadata:custom,amount_total:100000}),200)
  assert.equal(JSON.parse(calls.shift().body).properties.amount,100000)
  assert.equal(await webhook(),200)
  assert.equal(await webhook({},'checkout.session.async_payment_succeeded'),200)
  assert.equal(calls.length,2)
  for(const call of calls){
    assert.equal(call.url,'https://us.i.posthog.com/capture/')
    assert(!call.body.includes('private'))
    const capture=JSON.parse(call.body)
    assert.equal(capture.uuid,id)
    assert.equal(capture.event,'coffee_payment_completed')
    assert.equal(capture.properties.amount,1000)
  }
})

function donate(origin,amount,Origin=origin){
  return fetch(origin+'/donate',{method:'POST',redirect:'manual',
    headers:{Origin},body:new URLSearchParams({amount,currency:'eur',returnPath:'//elsewhere.invalid'})})
}

test('standalone donation form refuses invalid amounts and off-site submissions',async t=>{
  const logs=[]
  t.mock.method(console,'info',(...args)=>logs.push(args))
  const {origin,calls}=await fixture(t)
  const page=await fetch(origin+'/donate?source=github')
  assert.match(await page.text(),/name="amount"/)
  assert.match(page.headers.get('content-security-policy'),/frame-ancestors 'none'/)
  assert.equal(calls.length,0)
  assert.equal((await donate(origin,'1000','https://other.invalid')).status,403)
  const cases=[
    ['','empty'],['0','zero'],['0.49','below_minimum'],['1.005','ambiguous_separator'],
    ['1,000','ambiguous_separator'],['-20','negative'],['1e3','invalid_format'],
    ['1000000','above_maximum'],['<script>','invalid_format'],['€25','currency_symbol'],
    ['0.001','extra_fraction_digits'],['1,23,4','multiple_separators']
  ]
  for(const [invalid] of cases)
    assert.equal((await donate(origin,invalid)).status,400)
  assert.equal(calls.length,0)
  assert.deepEqual(logs,cases.map(([,reason])=>[JSON.stringify({event:'donation_form_rejected',reason})]))
})

test('donation diagnostics omit form contents and distinguish malformed requests from valid checkouts',async t=>{
  const logs=[]
  t.mock.method(console,'info',(...args)=>logs.push(args))
  const {origin,calls}=await fixture(t)
  for(const raw of ['note=private','amount=42&amount=23','amount='+'x'.repeat(4096)]){
    const response=await fetch(origin+'/donate',{method:'POST',headers:{Origin:origin},body:new URLSearchParams(raw)})
    assert.equal(response.status,400)
  }
  assert.equal((await donate(origin,'0.50')).status,303)
  assert.equal(calls.length,1)
  assert.deepEqual(logs,['missing_amount','duplicate_amount','invalid_request'].map(reason=>
    [JSON.stringify({event:'donation_form_rejected',reason})]))
})

test('standalone donation form accepts exact USD amounts and redirects only to Stripe',async t=>{
  const {origin,calls}=await fixture(t)
  for(const [amount,cents] of [['1000','100000'],['.50','50'],['23,09','2309'],['999999.99','99999999'],
    ['$5','500'],[' 5 $ ','500'],['USD 5,5','550'],['5.','500'],['5,','500'],['5 usd','500'],
    ['$1,234.56','123456'],['1.234,56 $','123456']]){
    const result=await donate(origin,amount)
    assert.equal(result.status,303)
    assert.equal(result.headers.get('location'),checkoutURL)
    const form=Object.fromEntries(calls.shift().body)
    assert.equal(form['line_items[0][price_data][unit_amount]'],cents)
    assert.equal(form['line_items[0][price_data][currency]'],'usd')
    assert.equal(form['branding_settings[display_name]'],'Humanoit')
    assert.equal(form['branding_settings[logo][url]'],site+'/humanoit.png')
    assert.equal(form['metadata[tier]'],'custom')
    assert.equal(form.cancel_url,origin+'/donate')
  }
})

test('standalone donation page stays disabled without a Stripe key',async t=>{
  const {origin}=await fixture(t,{secretKey:''})
  const page=await fetch(origin+'/donate')
  assert.equal(page.status,503)
  assert.doesNotMatch(await page.text(),/<form/)
})

test('donation form handles spaces and never quietly multiplies a decimal by a thousand',async t=>{
  const {origin,calls}=await fixture(t)
  t.mock.method(console,'info',()=>{})
  for(const value of ['5.000','2,500','0,005','-5$','5$5','$$5','5.1234','1,00.99','1 00']){
    const response=await donate(origin,value)
    assert.equal(response.status,400,value)
    const html=await response.text()
    assert.ok(html.includes('value="'+value+'"'))
    if(value==='2,500')assert.match(html,/2500/)
  }
  assert.equal(calls.length,0)
  for(const [value,cents] of [['1 200,00','120000'],['1\u202f200.25','120025'],['$,50','50']]){
    assert.equal((await donate(origin,value)).status,303)
    assert.equal(calls.shift().body.get('line_items[0][price_data][unit_amount]'),cents)
  }
})

test('donation errors explain the correction, escape the input and preserve it on Stripe failure',async t=>{
  const {origin}=await fixture(t,{request:async()=>Response.error()})
  t.mock.method(console,'info',()=>{})
  const invalid=await donate(origin,'"><script>evil()</script>&')
  const html=await invalid.text()
  assert.doesNotMatch(html,/<script>evil/)
  assert.match(html,/&quot;&gt;&lt;script&gt;/)
  assert.match(invalid.headers.get('content-security-policy'),/script-src 'sha256-/)
  const low=await donate(origin,'$0.40')
  assert.match(await low.text(),/at least \$0\.50/)
  const rejected=await donate(origin,'5,50$')
  assert.equal(rejected.status,502)
  assert.match(await rejected.text(),/value="5,50\$"/)
})
