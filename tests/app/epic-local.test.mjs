import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync,readFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {epicRoot,resolveAsset,resolveTable} from '../../services/epic-paths.mjs'
import {epicRequest} from '../../services/epic-local.mjs'
import assets from '../../services/epic-runtime.json' with {type:'json'}
import tables from '../../services/epic-tables.json' with {type:'json'}

test('Only listed local pack files use private locations and no data ships inline',()=>{
  for(const key of assets){
    const path='public/'+key
    assert.equal(resolveAsset(path),join(epicRoot,'Runtime',key))
    assert.equal(resolveAsset(new URL('../../'+path,import.meta.url)),resolveAsset(path))
    assert.ok(!existsSync(path),path)
  }
  for(const key of tables){
    const path='src/'+key
    assert.equal(resolveTable(path),join(epicRoot,'Tables',key))
    if(key.endsWith('.json'))assert.ok(!existsSync(path),path)
    else {
      const source=readFileSync(path,'utf8')
      assert.ok(source.includes("tables['"+key+"']") && source.length<512,path)
    }
  }
  for(const key of ['body/momentum.fmr','studio/momentum.skin','studio/momentum.ao']){
    assert.equal(resolveAsset('public/'+key),join(epicRoot,'Addons',key))
    assert.ok(!existsSync('public/'+key))
  }
  for(const file of ['public/auto-align/face.task','public/auto-align/pose.task','public/epic/unlisted.bin'])
    assert.equal(resolveAsset(file),resolve(file))
})

test('The private pack is loopback only and unrelated requests pass through',async()=>{
  const origin='http://127.0.0.1:5848'
  async function request(url,headers={},address='127.0.0.1',method='GET'){
    const req={url,headers:{host:'127.0.0.1:5848',...headers},socket:{remoteAddress:address},method}
    let status
    const res={setHeader(){},writeHead(code){status=code},end(){return status}}
    return epicRequest(req,res,()=>null)
  }
  for(const url of ['/api/humanoit/epic-tables','/epic/form-v1.bin','/api/humanoit/body-detail','/body/momentum.fmr','/stockings/stocking-folds.png',
    '/api/humanoit/athletic-body','/api/humanoit/body-detail/0']){
    assert.equal(await request(url,{origin:'https://example.org'}),403)
    assert.equal(await request(url,{host:'example.org'}),403)
    assert.equal(await request(url,{'sec-fetch-site':'cross-site'}),403)
    assert.equal(await request(url,{},'192.0.2.1'),403)
    assert.equal(await request(url,{},'127.0.0.1','POST'),403)
    assert.ok([200,404].includes(await request(url,{origin},'127.0.0.1','HEAD')))
  }
  for(const url of ['/epic/../Tables/rig/mapping.json','/epic/not-listed.bin','/epic/','/stockings/anything.png',
    '/api/humanoit/body-detail/../Skin/000.bin','/Skin/surface-2-2048.bin',
    '/api/humanoit/body-sources','/BodySources/Athletic.body','/api/humanoit/body-detail/9'])
    assert.equal(await request(url),null)
})

test('Missing private files finish HEAD requests with a bodyless 404',async()=>{
  const req={method:'HEAD',url:'/epic/form-v1.bin',headers:{host:'127.0.0.1'},socket:{remoteAddress:'127.0.0.1'}}
  const profile={profileOnly:true,addons:new Map()}
  let status
  const res={setHeader(){},writeHead(code){status=code},end(body){assert.equal(body,undefined);return status}}
  assert.equal(await epicRequest(req,res,()=>assert.fail('Unexpected fallback'),profile),404)
})
