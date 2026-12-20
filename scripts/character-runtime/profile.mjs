import {maskNames} from '../../src/portrait/mask-source.js'
import {join} from 'node:path'
import {readFile,realpath} from 'node:fs/promises'
import {humanoitPaths} from '../../services/humanoit-home.mjs'
import {readVerified,validate} from '../../services/package-store.mjs'
import {bindingKey} from '../../services/content-catalog.mjs'
import inventory from '../../services/pack-files.json' with {type:'json'}
import {components,studentFiles} from '../../src/character/components.js'
import {decodeComponent} from '../../src/character/arrays.js'
import {restoreAtlas} from './atlas.mjs'
import {nativeSurface,materialSurface} from './native-surface.mjs'
export {components}
export const directory=join(humanoitPaths().privateAssets,'CharacterRuntime')

export async function readProfileFiles(root=directory){
  const dir=join(root,'support')
  const manifest=join(dir,'index.json')
  if(await realpath(manifest)!==manifest)throw Error('Unexpected profile link')
  const {version,files}=JSON.parse(await readFile(manifest,'utf8'))
  if(![1,2,3,4].includes(version))throw Error('Unsupported profile revision')
  const assets=new Map()
  async function load(file,folder){
    const record=files[file]
    if(!Number.isSafeInteger(record?.bytes)||record.bytes<=0||record.bytes>64000000||
       !/^[a-f0-9]{64}$/.test(record.sha256))throw Error('Invalid local character manifest for '+file)
    assets.set(file,await readVerified(join(root,folder),file,{bytes:record.bytes,sha256:record.sha256}))
  }
  for(const name of components.values()){
    const file=version>=2?studentFiles[name.split('.')[0]]:name
    if(!assets.has(file))await load(file,'parameters')
    await load(name.split('.')[0]+'.hcs','support')
  }
  if(files['atlas.hcs'])await load('atlas.hcs','support')
  else{
    for(const id of maskNames)await load('makeup-'+id+'.gz','support')
    for(const file of ['foot.gz','binding.json'])if(files[file])await load(file,'support')
  }
  return assets
}

// Add-ons remain readable through their normal package routes. Only
// publish known bindings that also match the installed package catalog.
export function profileAddons(assets){
  const addons=new Map()
  const binding=assets.get('binding.json')
  if(binding)addons.set(bindingKey,validate(binding,inventory[bindingKey]))
  return addons
}

export async function loadProfile(root=directory,{profileOnly=false}={}){
  const assets=await readProfileFiles(root)
  const student=assets.has(studentFiles.body)
  const body=decodeComponent('body',assets.get(student?studentFiles.body:'body.v8'),assets.get('body.hcs'))
  if(body.quads||body.diagonal||body.uv||body.baseIndex||body.faceStarts)
    throw Error('Rebuild local character support for generated body topology')
  if(!body.blocks||!body.traversal)throw Error('Prepare the local character geometry profile first')
  if(profileOnly&&(!student||assets.has('atlas.hcs')))throw Error('This mode requires the native student profile.')
  const surface=nativeSurface(body)
  let legacy
  if(assets.has('atlas.hcs')){
    const atlas=decodeComponent('atlas',Buffer.alloc(0),assets.get('atlas.hcs'))
    assets.delete('atlas.hcs')
    legacy=restoreAtlas(body.base,atlas)
  }
  for(const [name,bytes] of materialSurface(surface,legacy))assets.set(name,bytes)
  const addons=profileOnly?new Map():profileAddons(assets)
  if(profileOnly){
    const {bakeProfileMaps}=await import('../../services/character-maps/index.mjs')
    for(const [key,bytes] of await bakeProfileMaps(surface))addons.set(key,bytes)
  }
  return {assets,addons,profileOnly,student,nativeOnly:!legacy,has:key=>components.has(key),keys:()=>components.keys()}
}
