// NixieFX ProjectSupportActions and CoffeeSupport, using Humanoit's native dialogs.
import {attr,button,div,h,icon,span} from '../ui.js'
import {projectModal} from './project-dialogs.js'
import './coffee.css'

export function coffeeButton(){
  return attr(button('Buy us coffee',openCoffee,'Coffee','pg-app-btn pg-coffee-btn','Support Humanoit with a coffee'),
    {'aria-label':'Buy us coffee','aria-haspopup':'dialog'})
}

function dialogFor(title,ic){
  const dialog=projectModal(title,ic)
  dialog.classList.add('pg-coffee-modal')
  dialog.closedBy='any'
  return dialog
}

export function thankForCoffee(){
  const dialog=dialogFor('Thank you','Heart')
  const thanks=div('pg-coffee-thanks',icon('Coffee'),h('strong','','That coffee is very much appreciated.'),
    span('','Humanoit stays free — you just made the next update a little easier to write.'))
  dialog.append(div('pg-coffee-body',thanks),
    div('pg-dialog-foot',button('Back to work',()=>dialog.close(),'','pg-btn primary')))
  dialog.showModal()
}

async function api(path,signal,tier){
  // With no-referrer, Firefox and WebKit send Origin: null for a POST in
  // same-origin mode. CORS mode keeps the origin without sharing the page URL.
  const response=await fetch('/coffee/'+path,{signal,mode:'cors',referrerPolicy:'no-referrer',redirect:'error',credentials:'omit',
    ...(tier?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({tier})}:{})})
  const data=await response.json().catch(()=>null)
  if(!response.ok||!data?.ok)throw Error(data?.error||'Donations are unavailable.')
  return data
}

function openCoffee(){
  const dialog=dialogFor('Buy us a coffee','Coffee')
  const controller=new AbortController()
  const {signal}=controller
  const close=()=>dialog.close()
  const error=attr(div('pg-coffee-error'),{role:'alert'})
  const options=attr(div('pg-coffee-loading',icon('LoaderCircle'),span('','Checking with Stripe…')),{'aria-live':'polite'})
  const submit=button('Continue to Stripe',checkout,'ExternalLink','pg-btn primary pg-coffee-submit')
  submit.disabled=true
  let selected,tab
  dialog.append(div('pg-coffee-body',
    h('p','pg-coffee-intro','Humanoit is free, and it stays that way. If it made your work easier, a coffee is a lovely way to say so — nothing is unlocked, nothing changes, we just get a nicer morning.'),
    options,error,
    div('pg-coffee-secure',icon('Lock'),span('','Payment is handled on Stripe’s own checkout page. Card details never reach Humanoit.'))),
    div('pg-dialog-foot',button('Maybe later',close,'','pg-btn'),submit))
  dialog.addEventListener('close',()=>{
    controller.abort()
    tab?.close()
  })
  dialog.showModal()

  api('config',signal).then(({enabled,tiers})=>{
    if(!dialog.open)return
    if(!enabled){
      options.className='pg-coffee-note'
      options.textContent='Donations are not switched on yet — the Stripe key is still missing on the server. Nothing to do on your side.'
      return
    }
    if(!tiers?.length)throw Error('Donations are unavailable.')
    const group=attr(div('pg-coffee-tiers'),{role:'radiogroup','aria-label':'Coffee size'})
    const check=span('pg-coffee-tier-check',icon('Check'))
    function select(index){
      selected=tiers[index].id
      for(const [i,item] of items.entries()){
        item.classList.toggle('active',i===index)
        item.setAttribute('aria-checked',String(i===index))
        item.tabIndex=i===index?0:-1
      }
      items[index].append(check)
    }
    const items=tiers.map((tier,i)=>{
      const item=attr(button('',()=>select(i),'','pg-coffee-tier'),{role:'radio'})
      item.append(span('pg-coffee-tier-amount',tier.display),span('pg-coffee-tier-label',tier.label),
        span('pg-coffee-tier-note',tier.note))
      item.onkeydown=event=>{
        const step={ArrowLeft:-1,ArrowRight:1,ArrowUp:-1,ArrowDown:1}[event.key]
        if(!step)return
        event.preventDefault()
        const next=(i+step+items.length)%items.length
        select(next)
        items[next].focus()
      }
      return item
    })
    group.append(...items)
    select(Math.floor(tiers.length/2))
    const custom=attr(h('a','pg-coffee-custom','Donate a custom amount',icon('ExternalLink')),
      {href:'/donate',target:'_blank',rel:'noopener'})
    options.replaceWith(group,custom)
    submit.disabled=false
  }).catch(e=>{
    options.remove()
    error.textContent=e.message
  })

  async function checkout(){
    if(!selected||submit.disabled)return
    // Open synchronously during the click, before awaiting Stripe. Keep the
    // user's project in this tab, inaccessible to the payment page.
    tab=window.open('about:blank','_blank')
    if(!tab){
      error.textContent='Your browser blocked the Stripe tab. Please allow pop-ups and try again.'
      return
    }
    tab.opener=null
    const choices=dialog.querySelectorAll('.pg-coffee-tier')
    submit.disabled=true
    submit.setAttribute('aria-busy','true')
    choices.forEach(item=>item.disabled=true)
    error.textContent=''
    submit.replaceChildren(icon('LoaderCircle'),span('','Opening Stripe…'))
    try{
      const {url}=await api('checkout',signal,selected)
      if(!dialog.open)return
      if(tab.closed||!url?.startsWith('https://checkout.stripe.com/'))throw Error('Stripe could not start the checkout.')
      tab.location.replace(url)
      tab=null
      close()
    }catch(e){
      tab?.close()
      tab=null
      if(!dialog.open)return
      choices.forEach(item=>item.disabled=false)
      submit.disabled=false
      submit.removeAttribute('aria-busy')
      submit.replaceChildren(icon('ExternalLink'),span('','Continue to Stripe'))
      error.textContent=e.message
    }
  }
}
