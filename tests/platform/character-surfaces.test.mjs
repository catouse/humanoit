import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,mkdir,readFile,rm,writeFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {tmpdir} from 'node:os'
import {dirname,join} from 'node:path'
import {readMountedFile,availableMountedFiles} from '../../services/package-store.mjs'
import {installCharacter} from '../../services/character-install.mjs'
import {managedFolder,characterPackages,characterRoutes,characterRoute} from '../../services/character-catalog.mjs'
import runtime from '../../services/epic-runtime.json' with {type:'json'}
import tables from '../../services/epic-tables.json' with {type:'json'}
import files from '../../services/pack-files.json' with {type:'json'}
import pins from '../../services/character-pins.json' with {type:'json'}
import {makeupTypes} from '../../src/portrait/makeup.js'
import {lashTypes} from '../../src/portrait/head-properties.js'

async function sandbox(t){
  const dir=await mkdtemp(join(tmpdir(),'humanoit-test-surfaces-'))
  t.after(()=>rm(dir,{force:true,recursive:true}))
  return dir
}

test('the editor no longer requests a package for eye colors, makeup or lash masks',()=>{
  assert.ok(!pins.groups.surfaces)
  assert.ok(!pins.inputs['T_iris_color_picker.uasset'])
  assert.ok(!characterPackages.surfaces)
  assert.ok(!characterRoutes.has(characterRoute('surfaces')))
  const surface=key=>/^epic\/(eyes|head-material|makeup)\//.test(key)
  assert.ok(!runtime.some(surface))
  assert.ok(!tables.includes('portrait/head-textures.json'))
  assert.ok(!Object.keys(files).some(key=>key.startsWith('Runtime/')&&surface(key.slice(8))))
  assert.ok(!files['Tables/portrait/head-textures.json'])
  assert.ok(!Object.keys(pins.inputs).some(key=>/^T_(?:BlushMakeup_|EyeMakeup_|LipsMakeup_|FoundationConcealer_|Eyelashes_)/.test(key)))
})

test('the editor provides the makeup, lash, dental and eye previews',async()=>{
  const makeup=Object.values(makeupTypes).flat().filter(id=>id!=='None')
  const lashes=lashTypes.filter(id=>id!=='none')
  const previews=[...makeup,...lashes,'teeth'].map(id=>'thumbs/features/'+id+'.webp')
  const assets=(await readFile('services/web-assets.txt','utf8')).trim().split(/\r?\n/)
  for(let i=1;i<=12;i++)previews.push('thumbs/features/eye-'+String(i).padStart(2,'0')+'.webp')
  assert.equal(previews.length,34)
  assert.deepEqual(assets.filter(key=>key.startsWith('thumbs/features/')).sort(),previews.sort())
  for(const path of previews){
    const bytes=await readFile('public/'+path)
    assert.equal(bytes.toString('ascii',8,12),'WEBP',path)
  }
  assert.ok(!Object.keys(pins.inputs).some(name=>/^T_(EyePreset_|HairColorImage)/.test(name)))
})

test('the retired surface route cannot install or expose old palettes and masks',async t=>{
  const root=await sandbox(t),pack=join(root,'empty'),folder=join(root,managedFolder,'surfaces')
  await mkdir(pack)
  const old=['Runtime/epic/eyes/picker.bin','Runtime/epic/eyes/picker.png',
    'Runtime/epic/makeup/Cupid.bin','Runtime/epic/head-material/ShortFine.png','Tables/portrait/head-textures.json']
  for(const key of old){
    const path=join(folder,key)
    await mkdir(dirname(path),{recursive:true})
    await writeFile(path,key)
  }
  await assert.rejects(installCharacter('surfaces',{root,pack,signal:new AbortController().signal,progress:()=>{},
    prepareTools:()=>assert.fail('unexpected conversion'),receivePack:()=>assert.fail('unexpected download')}),
    /Unknown character package/)
  assert.deepEqual(await availableMountedFiles(pack,root),[])
  for(const key of old){
    await assert.rejects(readMountedFile(key,pack,root),/Unknown package file/)
    assert.equal(await readFile(join(folder,key),'utf8'),key)
  }
})

test('official faces and illustrated starters have distinct bundled or pinned portraits without a private pack',async()=>{
  const {starter}=await import('../../src/content/starter.js')
  const {facePackages}=await import('../../src/content/character-library.js')
  const {libraryObjects,objectName}=await import('../../services/content-catalog.mjs')
  const faces=[...starter.faces,...facePackages]
  const pinned=faces.filter(item=>item.preview)
  const portraits=faces.filter(item=>!item.preview).map(item=>'thumbs/faces/'+item.id+'.webp')
  for(const body of starter.bodies)if(body.thumb)portraits.push(body.thumb.replace(/^\.\//,''))
  const assets=(await readFile('services/web-assets.txt','utf8')).split(/\r?\n/)
  const images=new Set()
  for(const path of portraits){
    assert.ok(assets.includes(path),path)
    const bytes=await readFile('public/'+path)
    assert.equal(bytes.toString('ascii',8,12),'WEBP',path)
    images.add(createHash('sha256').update(bytes).digest('hex'))
  }
  for(const {id,preview} of pinned){
    assert.ok(!assets.includes('thumbs/faces/'+id+'.webp'))
    assert.deepEqual(libraryObjects.get(objectName(preview)),preview)
    images.add(preview.sha256)
  }
  assert.equal(images.size,portraits.length+pinned.length)
})
