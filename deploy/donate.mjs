import {createHash} from 'node:crypto'

export function validCents(amount){
  return Number.isInteger(amount)&&amount>=50&&amount<=99999999
}

// Shared by the checkout route and the optional browser preview. Keep this
// function self-contained. Only the server's result is submitted to Stripe.
function parseAmount(input){
  const fail=(reason,message='Enter a USD amount like $5 or 5.50.')=>({reason,message})
  const value=input.trim().replace(/[\u00a0\u202f]/g,' ')
  if(!value)return fail('empty','Enter an amount of at least $0.50.')
  const number=value.replace(/^(?:\$|USD)\s*|\s*(?:\$|USD)$/i,'').trim()
  if(/\p{Sc}/u.test(number))return fail('currency_symbol','Use US dollars, with one $ sign or none.')
  if(number.startsWith('-'))return fail('negative','Enter a positive amount of at least $0.50.')

  // Explicit grouping and decimal separators make the locale unambiguous.
  let plain=number
  if(/^[1-9]\d{0,2},\d{3}\.\d{1,2}$/.test(number))plain=number.replace(',','')
  else if(/^[1-9]\d{0,2}\.\d{3},\d{1,2}$/.test(number))plain=number.replace('.','')
  else if(/^[1-9]\d{0,2} \d{3}(?:[.,]\d{1,2})?$/.test(number))plain=number.replace(' ','')
  else if(/^[1-9]\d{0,2}[.,]\d{3}$/.test(number)){
    const suggestion=number.replace(/[.,]/,'')
    const decimal=number.endsWith('0')?number.slice(0,-1).replace(',','.'):null
    return {reason:'ambiguous_separator',suggestion,decimal,
      message:'For thousands, enter '+suggestion+'. For cents, use one or two decimal places.'}
  }
  if(/[.,].*[.,]/.test(plain))return fail('multiple_separators','Check the separators. Try 1234.56 or 1234,56.')
  if(/^\d*[.,]\d{3,}$/.test(plain))return fail('extra_fraction_digits','Use at most two digits for cents, like 5.25.')
  const parts=/^(\d+)(?:[.,](\d{0,2}))?$|^[.,](\d{1,2})$/.exec(plain)
  if(!parts)return fail('invalid_format')
  const dollars=(parts[1]||'').replace(/^0+/,'')
  if(dollars.length>6)return fail('above_maximum','Enter $999,999.99 or less.')
  const amount=Number(dollars)*100+Number((parts[2]||parts[3]||'').padEnd(2,'0'))
  if(amount<50)return fail(amount?'below_minimum':'zero','Enter at least $0.50.')
  return {amount}
}

export function rejectedDonation(reason){
  // Fixed categories only. Never log request data or payment information.
  console.info(JSON.stringify({event:'donation_form_rejected',reason}))
}

export function customDonation(body){
  const amounts=new URLSearchParams(body.toString()).getAll('amount')
  if(amounts.length!==1){
    rejectedDonation(amounts.length?'duplicate_amount':'missing_amount')
    return {error:'Enter one donation amount.',value:''}
  }
  const value=amounts[0]
  const result=parseAmount(value)
  if(result.reason){
    rejectedDonation(result.reason)
    return {error:result.message,value}
  }
  return {value,tier:{id:'custom',label:'Custom donation',amount:result.amount}}
}

function enhance(parse){
  const field=document.getElementById('amount')
  const presets=document.getElementById('presets')
  const choices=document.getElementById('choices')
  const decimal=document.getElementById('decimal')
  const suggestion=document.getElementById('suggestion')
  const error=document.getElementById('error')
  const action=document.getElementById('action')
  const usd=new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'})
  function update(editing){
    const result=parse(field.value)
    for(const button of presets.children)
      button.setAttribute('aria-pressed',String(result.amount===Number(button.value)*100))
    if(editing){
      error.textContent=''
      field.removeAttribute('aria-invalid')
    }
    choices.hidden=!result.suggestion
    action.parentElement.hidden=Boolean(result.suggestion)
    if(result.suggestion){
      error.textContent=result.decimal?'Which amount did you mean?':'For thousands, confirm the amount below. For cents, use up to two decimal places.'
      decimal.hidden=!result.decimal
      if(result.decimal){
        decimal.value=result.decimal
        decimal.textContent='Use '+usd.format(Number(result.decimal))
      }
      suggestion.value=result.suggestion
      suggestion.textContent='Use '+usd.format(Number(result.suggestion))
    }
    document.getElementById('help').hidden=Boolean(error.textContent)
    action.textContent=result.amount?'Continue with '+usd.format(result.amount/100):'Continue to Stripe'
  }
  function choose(event){
    field.value=event.currentTarget.value
    update(true)
  }
  for(const button of presets.children)button.addEventListener('click',choose)
  decimal.addEventListener('click',choose)
  suggestion.addEventListener('click',choose)
  field.addEventListener('focus',()=>{
    if(!field.hasAttribute('aria-invalid'))field.select()
  })
  field.addEventListener('input',()=>update(true))
  window.addEventListener('pageshow',()=>update(false))
  update(false)
  presets.hidden=false
}

// The native POST works without JS. Only the static preview script is
// allowed by CSP. No user input is interpolated into CSS or JavaScript.
const script='('+enhance.toString()+')('+parseAmount.toString()+')'
const hash=createHash('sha256').update(script).digest('base64')
const escapeHtml=text=>text.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')

export function donationPage(res,status=200,error='',value='5'){
  res.writeHead(status,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store',
    'Referrer-Policy':'same-origin','X-Content-Type-Options':'nosniff',
    'Content-Security-Policy':"default-src 'none'; script-src 'sha256-"+hash+"'; style-src 'unsafe-inline'; img-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self' https://checkout.stripe.com"})
  res.end(`<!doctype html>
<html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Support Humanoit</title><link rel="icon" href="/humanoit-favicon.png">
<style>
*{box-sizing:border-box}
[hidden]{display:none!important}
:root{color-scheme:dark;--accent:#c2df9a;--muted:#c3bdb4;--border:#57534b}
body{margin:0;display:grid;place-items:center;min-height:100svh;padding:16px;background:#191816;color:#fcf8f1;font:16px/1.5 system-ui,sans-serif}
main{width:min(100%,460px);min-width:0;border:1px solid #464139;border-radius:22px;background:#272520;box-shadow:0 24px 60px #0004;overflow:hidden}
header,form{padding:clamp(20px,6vw,34px)}
header{position:relative;background:linear-gradient(116deg,#342e27,#2b2823);border-bottom:1px solid #494238;padding-bottom:25px}
a{display:inline-flex;align-items:center;gap:9px;font-weight:650;letter-spacing:-.03em;color:inherit;text-decoration:none}
a:hover{color:var(--accent)}
.art{position:absolute;right:4%;top:6%;width:25%;max-width:105px;transform:rotate(12deg);pointer-events:none}
h1{font-size:clamp(24px,6vw,32px);line-height:1.16;letter-spacing:-.032em;margin:26px 0 9px;font-weight:670;position:relative}
p{color:var(--muted);font-size:15px;margin:0;text-wrap:pretty}
header p+p{margin-top:10px}
form{padding-top:25px;padding-bottom:26px}
label{display:block;font-size:15px;font-weight:600}
#presets{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-top:12px}
button,input{font:inherit;color:inherit;min-width:0}
button{cursor:pointer;background:#34322c;border:1px solid var(--border);border-radius:10px;font-size:17px;font-weight:600;min-height:46px;padding:6px}
button:hover{border-color:var(--accent)}
button[aria-pressed=true]{border-color:var(--accent);background:#353e2a;color:var(--accent);box-shadow:inset 0 0 0 1px var(--accent)}
.amount{display:flex;align-items:center;gap:8px;padding:0 16px;background:#1a1916;border:1px solid #736c60;border-radius:11px;margin-top:13px}
input{width:100%;padding:12px 0;font-size:24px;background:none;border:0;outline:none;font-variant-numeric:tabular-nums}
.amount span{color:var(--muted);font:600 14px ui-monospace,monospace}
:focus-visible:not(input),.amount:focus-within{outline:2px solid var(--accent);outline-offset:3px}
.amount:has([aria-invalid=true]){border-color:#ffab97}
#help{font-size:13px;margin-top:9px;text-wrap:pretty}
#error{color:#ffb9aa;font-size:14px}
#error:not(:empty){margin-top:10px}
#choices{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px}
#choices button{flex:auto;font-size:15px;color:var(--accent);padding-inline:10px}
.submit{width:100%;display:flex;align-items:center;justify-content:center;gap:10px;margin-top:23px;background:var(--accent);color:#20291a;border:0;min-height:54px;font-size:16px;font-weight:700}
.submit:hover{background:#d3ecb0}
small{display:flex;align-items:center;justify-content:center;gap:6px;color:var(--muted);font-size:13px;margin-top:13px}
svg{flex:none}
@media(max-width:365px){body{padding:9px}header,form{padding:18px}#presets{gap:5px}button{font-size:16px}small{font-size:12px}}
</style></head><body>
<main>
<header>
<a href="/" aria-label="Humanoit home"><img src="/humanoit.png" width="31" height="31" alt="">Humanoit</a>
<svg class="art" viewBox="0 0 160 130" aria-hidden="true" fill="none" stroke="#ff9e48" stroke-width=".85">
<path d="M80 117C63 102 14 74 14 41C14 6 62 1 80 32C98 1 146 6 146 41C146 74 97 102 80 117Z"/>
${Array.from({length:9},(_,i)=>'<path opacity=".65" d="M80 117C'+(63+i*2)+' 102 '+(20+i*7)+' 74 '+(20+i*7)+' 41Q'+(33+i*5)+' '+(1+i*4)+' 80 32Q'+(127-i*5)+' '+(1+i*4)+' '+(140-i*7)+' 41C'+(140-i*7)+' 74 '+(97-i*2)+' 102 80 117"/>').join('')}
<path opacity=".55" d="M14 41Q47 24 80 32Q113 24 146 41M16 53Q80 30 144 53M21 63Q80 45 139 63M29 74Q80 61 131 74M41 86Q80 78 119 86M56 98Q80 94 104 98"/>
</svg>
<h1>A little token of support</h1>
<p>I build Humanoit for fun, and it’ll always be free. You’d be surprised how many AI tokens it takes to get one eyebrow just right.</p>
<p>If you’d like to chip in, every little bit helps. 🧡</p>
</header>
${status===503?'<p role="alert" style="padding:24px">'+escapeHtml(error)+'</p>':`<form method="post" action="/donate">
<label for="amount">One-time donation</label>
<div id="presets" hidden>${[1,5,10,25].map(n=>'<button type="button" value="'+n+'">$'+n+'</button>').join('')}</div>
<div class="amount"><input id="amount" name="amount" aria-label="One-time donation amount (USD)" type="text" inputmode="decimal" required autocomplete="off" placeholder="Enter amount" value="${escapeHtml(value)}" aria-describedby="help error"${status===400?' aria-invalid="true" autofocus':''}><span>USD</span></div>
<p id="help">Enter any amount of $0.50 or more.</p>
<p id="error" role="alert">${escapeHtml(error)}</p>
<div id="choices" hidden><button type="button" id="decimal"></button><button type="button" id="suggestion"></button></div>
<button class="submit" type="submit"><span id="action" aria-live="polite">Continue to Stripe</span>
<svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10h14m-6-6 6 6-6 6"/></svg></button>
<small><svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="2.5" y="7" width="11" height="8" rx="2"/><path d="M5 7V4a3 3 0 0 1 6 0v3"/></svg>Review and pay securely on Stripe</small>
</form><script>${script}</script>`}
</main></body></html>`)
}
