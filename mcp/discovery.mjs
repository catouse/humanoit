import {isDeepStrictEqual} from 'node:util'
import {z} from 'zod'
import {commands} from '../src/automation/protocol.js'
import {toolCatalog} from '../src/automation/tool-catalog.js'

// Never import code, resolve links, or read a filesystem path from the tab.
const object=z.looseObject({type:z.literal('object')})
const tool=z.object({
  name:z.string().regex(/^humanoit_[a-z0-9_]{1,80}$/).refine(name=>!['humanoit_pair','humanoit_editor_catalog'].includes(name)),
  description:z.string().max(16000),inputSchema:object,outputSchema:object,
  annotations:z.object({readOnlyHint:z.boolean(),destructiveHint:z.boolean(),openWorldHint:z.boolean()})
})
const text=z.string().min(1).max(512*1024)
const catalog=z.object({version:z.literal(1),tools:z.array(tool).min(1).max(512),
  guides:z.record(z.string().regex(/^[a-z][a-z0-9-]{0,63}$/),text),hairBrief:text})
const forwarded={handler:true,inputSchema:z.record(z.string(),z.unknown()),
  outputSchema:z.looseObject({image:z.object({mimeType:z.enum(['image/png','image/jpeg','image/webp']),data:z.string()}).optional()})}

export function discovery(notify){
  const fallback=toolCatalog()
  const schemas=new Map(fallback.map(t=>[t.name,[t.inputSchema,t.outputSchema]]))
  let live,waiting
  function finish(){
    if(!waiting)return
    clearTimeout(waiting.timer)
    waiting.resolve()
    waiting=undefined
  }
  return {
    // First resource reads following a pair must see the connected tab's
    // catalog. Older tabs can decline discovery without blocking the client.
    begin(){
      finish()
      waiting=Promise.withResolvers()
      waiting.timer=setTimeout(finish,3000)
    },
    get ready(){return waiting?.promise},
    get tools(){return live?.tools??fallback},
    get guides(){return live?.guides},
    get hairBrief(){return live?.hairBrief},
    reset(){finish();if(live){live=undefined;notify()}},
    accept(value){
      finish()
      const parsed=catalog.safeParse(value)
      if(!parsed.success)return
      const next=parsed.data,tools=new Map()
      for(const item of next.tools){
        if(tools.has(item.name))return
        const same=isDeepStrictEqual(schemas.get(item.name),[item.inputSchema,item.outputSchema])
        tools.set(item.name,same?commands[item.name]:forwarded)
      }
      live=next
      notify()
      return tools
    }
  }
}
