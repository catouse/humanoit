import {componentRoute} from '../src/character/components.js'
import {readFile,realpath,stat} from 'node:fs/promises'
import {join,extname} from 'node:path'
import runtime from './epic-runtime.json' with {type:'json'}
import {epicRoot} from './epic-paths.mjs'
import {addonPaths} from './package-catalog.mjs'
import {readMountedFile} from './package-store.mjs'
import {loadTables} from './epic-data.mjs'
import {bodyDetail} from './body-detail.mjs'
import {createHash} from 'node:crypto'
import sources from './body-sources.json' with {type:'json'}

const allowed=new Set(runtime.map(key=>'/'+key))
const local=new Set(['127.0.0.1','::1','::ffff:127.0.0.1'])
const mime={'.png':'image/png','.jpg':'image/jpeg','.webp':'image/webp'}
const manifest='/api/humanoit/epic-tables'
const detail='/api/humanoit/body-detail'
const athletic='/api/humanoit/athletic-body'
const textures=new Map(sources.textures.map((_,i)=>[detail+'/'+i,i]))
textures.set(detail,2)

async function fileFor(key,folder='Runtime'){
  const path=join(await realpath(epicRoot),folder,key)
  if(await realpath(path)!==path||!(await stat(path)).isFile())throw Error('Missing private file')
  return path
}

// Only exact local paths on the development server. No public directory mount,
// listing, absolute filename query, cross-origin access or on-disk build copy.
export async function epicRequest(req,res,next,profile){
  const path=req.url.split('?')[0]
  const component=profile&&path.startsWith(componentRoute)
  if(!component&&path!==manifest&&path!==athletic&&!textures.has(path)&&!allowed.has(path)&&!addonPaths.has(path.slice(1)))return next()
  const {host,origin}=req.headers
  res.setHeader('Cache-Control','private, no-store')
  res.setHeader('Cross-Origin-Resource-Policy','same-origin')
  res.setHeader('X-Content-Type-Options','nosniff')
  if(!['GET','HEAD'].includes(req.method)||!local.has(req.socket.remoteAddress)||
    !/^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(host)||
    (origin&&origin!==(req.socket.encrypted?'https://':'http://')+host)||
    (req.headers['sec-fetch-site']&&req.headers['sec-fetch-site']!=='same-origin')){
    res.writeHead(403)
    return res.end()
  }
  try{
    let bytes,type
    if(component){
      bytes=profile.assets.get(path.slice(componentRoute.length))
      if(!bytes)throw Error('Unknown character component')
      type='application/octet-stream'
      res.setHeader('X-Humanoit-Character','direct')
    }else if(profile?.profileOnly){
      // This local review must never fall back to installed character data.
      bytes=profile.addons.get('Runtime/'+path.slice(1))
      if(!bytes)throw Error('Unavailable in profile-only mode')
      type='application/octet-stream'
    }else if(path===manifest){
      bytes=Buffer.from(JSON.stringify(loadTables(undefined,undefined,profile)))
      type='application/json'
    }else if(path===athletic){
      bytes=await readFile(await fileFor('Athletic.body','BodySources'))
      if(createHash('sha256').update(bytes).digest('hex')!==sources.athletic)throw Error('Unexpected body archive')
      type='application/octet-stream'
    }else if(textures.has(path)){
      const index=textures.get(path)
      bytes=await bodyDetail(await fileFor('surface-'+index+'-2048.bin','Skin'),index)
      type='application/octet-stream'
    }else{
      const key=addonPaths.get(path.slice(1))??'Runtime/'+path.slice(1)
      if(profile?.has(key))throw Error('Replaced by local character runtime')
      bytes=profile?.addons?.get(key)??await readMountedFile(key)
      type=mime[extname(path)]||'application/octet-stream'
    }
    res.writeHead(200,{'Content-Type':type,'Content-Length':bytes.length})
    return res.end(req.method==='HEAD'?undefined:bytes)
  }catch{
    res.writeHead(404)
    return res.end(req.method==='HEAD'?undefined:'Private character data unavailable')
  }
}
export function localCharacter(profile){
  return {
    name:'humanoit-private-character-data',
    configureServer(server){
      server.middlewares.use((req,res,next)=>epicRequest(req,res,next,profile))
    }
  }
}
export const epicLocal=localCharacter()
