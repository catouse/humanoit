// Run after npm run build:web. Reports interface text that has no entry in the
// active language file, so a translator can see what is still missing.
import {readFileSync} from 'node:fs'
import {once} from 'node:events'
import {chromium} from 'playwright-core'
import {webServer} from '../../deploy/web.mjs'

const catalog=JSON.parse(readFileSync(new URL('../../src/app/i18n/zh-CN.json',import.meta.url),'utf8'))
const browser=await chromium.launch({channel:'chrome',headless:true})
const server=webServer()
try{
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const origin='http://127.0.0.1:'+server.address().port
  const page=await browser.newPage({locale:'zh-CN',viewport:{width:1280,height:800}})
  page.setDefaultTimeout(15000)
  await page.goto(origin+'/?lang=zh-CN')
  await page.waitForFunction(()=>document.documentElement.lang==='zh-CN')

  const text=await page.evaluate(()=>{
    const skip='script,style,code,pre,textarea,svg,canvas,[contenteditable],[translate=no],.pg-project-tab-name,.pg-project-option,.pg-welcome-project-copy,.pg-welcome-project-icon,.pg-brand-name span'
    const out=[]
    ;(function walk(node){
      if(node.nodeType===3){const t=node.data.trim();if(t.length>=2&&t.length<=60)out.push(t);return}
      if(node.nodeType!==1||node.matches(skip))return
      for(let c=node.firstChild;c;c=c.nextSibling)walk(c)
    })(document.body)
    return [...new Set(out)].sort()
  })
  const attributes=await page.evaluate(()=>{
    const skip='script,style,code,pre,textarea,svg,canvas,[contenteditable],[translate=no]'
    const out=[]
    document.querySelectorAll('*').forEach(el=>{
      if(el.matches(skip))return
      for(const name of ['title','placeholder','aria-label','alt']){
        const value=el.getAttribute(name)
        if(value&&value.trim().length>=2)out.push(value.trim())
      }
    })
    return [...new Set(out)].sort()
  })

  // Values, units and proper names are expected to stay as they are.
  const untranslated=[...text,...attributes].filter(value=>{
    if(Object.hasOwn(catalog,value))return false
    if(value===value.toUpperCase())return false
    if(/^https?:/.test(value))return false
    if(/^[\u4e00-\u9fff\s\d]+$/.test(value))return false
    return true
  })
  const unique=[...new Set(untranslated)].sort()
  console.log('Strings without a translation on the launch screen:',unique.length)
  for(const value of unique)console.log('  '+value)
}finally{
  await browser.close()
  server.close()
}
