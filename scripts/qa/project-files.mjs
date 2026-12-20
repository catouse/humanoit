// node scripts/qa/project-files.mjs [optional-project-archive ...]
// A fresh Playwright context and temporary home keep tests out of the real workspace.
import {epicRoot} from '../../services/epic-paths.mjs'
import {chromium} from 'playwright-core'
import {mkdtemp,mkdir,readFile,writeFile,rm} from 'node:fs/promises'
import {tmpdir,homedir} from 'node:os'
import {extname,join} from 'node:path'
import {createHash} from 'node:crypto'
import {isDeepStrictEqual} from 'node:util'
import assert from 'node:assert/strict'
import {unzipSync} from 'fflate'

const sha=bytes=>createHash('sha256').update(bytes).digest('hex')
function archive(bytes){
  const files=unzipSync(bytes)
  const json=name=>files[name]&&JSON.parse(Buffer.from(files[name]))
  const doc=json('project.json')
  for(const [file,hash] of [['faces.json','faceLibraryHash'],['wardrobe.json','wardrobeHash'],['lips.json','lipLibraryHash']]){
    if(files[file]||doc[hash])assert.equal(sha(files[file]),doc[hash],file)
  }
  for(const {id} of Object.values(doc.attachments||{}))assert.equal(sha(files['assets/'+id]),id)
  // Older archives have inline images. Expand the current deduplicated map references.
  const wardrobe=json('wardrobe.json')
  if(wardrobe?.maps){
    for(const item of wardrobe.items)for(const {material} of Object.values(item.regions))
      for(const [key,value] of Object.entries(material))
        if(typeof value==='string'&&value.startsWith('@map:'))material[key]=wardrobe.maps[Number(value.slice(5))]
    delete wardrobe.maps
  }
  return {doc,wardrobe,faces:json('faces.json'),lips:json('lips.json')}
}
function compare(original,saved){
  const same=(a,b,key)=>assert(isDeepStrictEqual(a,b),key+' changed during project round trip')
  for(const key of ['wardrobe','faces','lips'])same(original[key],saved[key],key)
  for(const key of ['attachments','preset','engine','custom','startClip'])same(original.doc[key],saved.doc[key],key)
  for(const key of ['units','rows','armOffset'])same(original.doc.detail?.sections?.[key],saved.doc.detail?.sections?.[key],key)
}

const home=await mkdtemp(join(tmpdir(),'humanoit-projects-'))
let browser,server
try{
  // Vite still needs the installed read-only assets when projects use a temporary home.
  process.env.HUMANOIT_EPIC_ROOT=epicRoot
  process.env.HOME=process.env.USERPROFILE=home
  delete process.env.HUMANOIT_HOME
  assert.equal(homedir(),home)
  const projects=join(home,'Humanoit','Projects')
  await mkdir(projects,{recursive:true})
  const read=file=>readFile(join(projects,file))
  const {createServer}=await import('vite')
  server=await createServer({envFile:false,cacheDir:join(home,'cache'),logLevel:'error',
    server:{host:'127.0.0.1',port:5173,strictPort:false,watch:null,open:false}})
  await server.listen()
  const origin='http://127.0.0.1:'+server.httpServer.address().port
  browser=await chromium.launch({channel:'chrome'})
  const page=await browser.newPage({viewport:{width:1440,height:900},reducedMotion:'reduce'})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.setDefaultTimeout(15000)
  const ready=()=>page.waitForFunction(()=>window.humanoit&&!humanoit.loading&&document.documentElement.dataset.ready==='true',null,{timeout:60000})
  const button=(name,scope=page)=>scope.getByRole('button',{name,exact:true})
  const dialog=name=>page.getByRole('dialog',{name,exact:true})
  const saveAs=dialog('Save project as'),unsaved=dialog('Unsaved changes'),launcher=dialog('Project launcher')
  const menu=async name=>{
    await button('Project menu').click()
    await page.getByRole('menuitem',{name}).click()
  }
  const rows=launcher.locator('button.pg-welcome-project-row')
  const search=launcher.getByLabel('Search projects')
  const activeTab=page.locator('.pg-project-tab.active .pg-project-tab-name')
  const nameField=page.getByLabel('Project name',{exact:true})
  const edit=async value=>{
    await activeTab.dblclick()
    await nameField.fill(value)
    await nameField.press('Enter')
    assert.equal(await page.evaluate(()=>humanoit.s.name),value)
  }
  const current=async file=>{
    await page.waitForFunction(file=>window.humanoit&&!humanoit.loading&&humanoit.origin.file===file,file,{timeout:60000})
    const {doc,wardrobe,faces}=archive(await read(file))
    const viewed=await page.evaluate(()=>({
      name:humanoit.s.name,attachments:humanoit.s.attachments,
      faces:humanoit.s.faceLibrary?.length,garments:humanoit.s.wardrobe?.items.length
    }))
    assert.deepEqual(viewed,{name:doc.name,attachments:doc.attachments,faces:faces?.length,garments:wardrobe?.items.length})
  }
  const open=async file=>{
    await search.fill(file)
    const row=rows.filter({hasText:file})
    await row.click()
    await launcher.waitFor({state:'hidden',timeout:60000})
    await current(file)
  }
  const save=async name=>{
    await saveAs.getByLabel('File name').fill(name)
    await button('Save',saveAs).click()
    await saveAs.waitFor({state:'hidden',timeout:60000})
    await current(name+'.humanoit')
  }
  const reload=async()=>{await page.reload();await ready()}

  const resetLauncher=async()=>{
    await page.goto(origin+'/')
    await launcher.waitFor()
    assert.equal(await page.locator('canvas').count(),0)
    assert.equal(await page.evaluate(()=>!!window.humanoit),false)
  }
  await resetLauncher()
  await button('Explore Templates',launcher).click()
  await rows.filter({hasText:'MetaHuman'}).first().waitFor()
  await button('Recent Projects',launcher).click()
  await launcher.getByText('No projects yet').waitFor()
  await page.goto(origin+'/?qa=1&preset=asian&motion=off')
  await ready()
  const ref=page.waitForEvent('filechooser')
  await page.locator('.ref-toggle').click()
  await page.locator('.ref-image[data-angle=Front] .ref-add').click()
  const reference=await page.evaluate(()=>document.createElement('canvas').toDataURL().split(',')[1])
  await (await ref).setFiles({name:'Reference.png',mimeType:'image/png',buffer:Buffer.from(reference,'base64')})
  await page.waitForFunction(()=>humanoit.s.attachments.referenceFront&&!humanoit.loading)
  await page.locator('.ref-toggle').click()

  const first='Round trip.humanoit'
  await page.locator('.top-save').click()
  await save('Round trip')
  const initial=archive(await read(first))
  assert(initial.doc.attachments.referenceFront)
  assert.equal(initial.doc.name,'Round trip')
  await edit('Edited')
  await page.keyboard.press('Control+s')
  await ready()
  assert.equal(archive(await read(first)).doc.name,'Edited')
  await reload()
  await current(first)
  await page.keyboard.press('Control+Shift+s')
  await saveAs.getByLabel('File name').fill(first)
  await button('Save',saveAs).click()
  await saveAs.getByRole('alert').filter({hasText:/already in use/}).waitFor()
  await button('Cancel',saveAs).click()
  assert.equal(archive(await read(first)).doc.name,'Edited')
  await edit('Unsaved')
  await menu('Close project')
  await button('Cancel',unsaved).click()
  assert.equal(await activeTab.textContent(),'Unsaved')
  await menu('Close project')
  await button('Discard',unsaved).click()
  await launcher.waitFor()
  await search.fill('does not exist')
  assert.equal(await rows.count(),0)
  await open(first)
  assert.equal(await activeTab.textContent(),'Edited')
  await edit('Keep this')
  await menu('Close project')
  await button('Save',unsaved).click()
  await launcher.waitFor()
  assert.equal(archive(await read(first)).doc.name,'Keep this')
  await page.reload()
  await launcher.waitFor()
  assert.equal(new URL(page.url()).pathname,'/')
  await open(first)
  await button('Close Keep this').click()
  await launcher.waitFor()
  await button('New Project',launcher).click()
  await launcher.waitFor({state:'hidden'})
  await ready()
  assert(!await page.evaluate(()=>humanoit.origin.file))
  assert.equal(new URL(page.url()).pathname,'/editor')
  const preset=await page.evaluate(()=>humanoit.s.preset)
  assert.equal(await activeTab.textContent(),'Untitled')
  await reload()
  assert.equal(await activeTab.textContent(),'Untitled')
  assert.equal(await page.title(),'Untitled · Humanoit Editor')
  assert.equal(await page.evaluate(()=>humanoit.s.preset),preset)
  assert(await page.evaluate(()=>!humanoit.origin.file&&!humanoit.saveId&&!humanoit.files.dirty()))
  await page.locator('.top-save').click()
  assert.equal(await saveAs.getByLabel('File name').inputValue(),'Untitled')
  await button('Cancel',saveAs).click()
  console.log('Close tab, New Project, refresh and first Save kept the Untitled draft detached')
  await edit('Draft one')
  await page.keyboard.press('Control+o')
  await open(first)
  assert.equal(await page.locator('.pg-project-tab').count(),2)
  assert.equal(await page.evaluate(()=>humanoit.undo.length),0)
  await edit('Draft two')
  await button('Draft one').click()
  await ready()
  assert.equal(await activeTab.textContent(),'Draft one')
  assert.equal(await page.evaluate(()=>humanoit.undo.length),1)
  await page.locator('.main-actions [aria-label^=Undo]').click()
  await ready()
  assert.equal(await activeTab.textContent(),'Untitled')
  await button('Switch project').click()
  await page.locator('.pg-project-option').filter({hasText:'Draft two'}).click()
  await ready()
  assert.equal(await activeTab.textContent(),'Draft two')
  await button('Close Untitled').click()
  assert.equal(await page.locator('.pg-project-tab').count(),1)
  await page.locator('.main-actions [aria-label^=Undo]').click()
  await ready()
  await current(first)
  console.log('Launcher entry, two unsaved projects, dropdown, isolated undo and closing a tab passed')
  compare(initial,archive(await read(first)))
  console.log('Open, edit, save, reload, cancel, discard, close, reopen, new and attached image passed')

  // A stale tab must not overwrite changes made after it opened the file.
  const before=await read(first)
  await writeFile(join(projects,first),before)
  await edit('Stale tab')
  const conflict=page.waitForResponse(r=>r.url().includes('/api/humanoit/projects')&&r.request().method()==='POST')
  await page.locator('.top-save').click()
  assert.equal((await conflict).status(),409)
  assert.equal(sha(await read(first)),sha(before))
  assert.equal(await activeTab.textContent(),'Stale tab')
  await ready()
  await saveAs.waitFor()
  await save('Recovery')
  console.log('Stale write rejected and edited copy recovered')

  await page.locator('.library-rail').getByRole('button',{name:'Presets'}).click()
  await button('Save as preset').click()
  await page.waitForFunction(()=>!humanoit.loading&&humanoit.saved.length===1)
  await current('Recovery.humanoit')
  await menu('Close project')
  await button('Browser saves',launcher).click()
  await rows.filter({hasText:'Saved in this browser'}).click()
  await launcher.waitFor({state:'hidden'})
  await reload()
  assert(await page.evaluate(()=>!!humanoit.saveId&&!humanoit.origin.file&&humanoit.s.name==='Recovery'))
  await menu('Open project')
  assert.equal(await launcher.locator('.pg-open-wizard').count(),0)
  const choose=page.waitForEvent('filechooser')
  await button('Open Project',launcher).click()
  const picker=await choose
  assert.equal(await picker.element().getAttribute('accept'),'.humanoit,.ultrahuman,.forma')
  await picker.setFiles({name:'External.forma',mimeType:'application/zip',buffer:before})
  await launcher.waitFor({state:'hidden'})
  assert.equal(await activeTab.textContent(),'Keep this')
  assert(await page.evaluate(()=>!humanoit.saveId&&!humanoit.origin.file))
  console.log('Browser saves and detached legacy imports passed')

  const fixtures=[['.forma',before],...await Promise.all(process.argv.slice(2).map(async path=>[extname(path),await readFile(path)]))]
  for(const [i,[extension,bytes]] of fixtures.entries()){
    const file='Legacy '+i+extension,name='Converted '+i
    await writeFile(join(projects,file),bytes)
    await menu('Open project')
    await open(file)
    await menu('Save as')
    await save(name)
    const original=archive(bytes),result=archive(await read(name+'.humanoit'))
    assert.equal(result.doc.name,name)
    assert.equal(sha(await read(file)),sha(bytes))
    compare(original,result)
    if(original.doc.hairHistoryId){
      assert(result.doc.hairHistoryId)
      assert.notEqual(result.doc.hairHistoryId,original.doc.hairHistoryId)
      assert.equal(await page.evaluate(()=>humanoit.s.hairHistoryId),result.doc.hairHistoryId)
    }
    await menu('Close project')
    await menu('Open project')
    await open(name+'.humanoit')
    await reload()
    await current(name+'.humanoit')
    console.log(extension,'copy',i,'verified',Object.keys(result.doc.attachments).length,'attachments,',
      result.wardrobe?.items.length||0,'garments,',result.faces?.length||0,'faces')
  }
  // Reload while character data is still loading, before the editor can
  // remember the new draft over the previously selected file.
  await resetLauncher()
  const boot=page.waitForRequest('**/api/humanoit/epic-tables')
  await button('New Project',launcher).click()
  await boot
  await reload()
  assert.equal(await activeTab.textContent(),'Untitled')
  await menu('New project')
  await ready()
  assert.equal(await activeTab.textContent(),'Untitled 2')
  await reload()
  assert.equal(await activeTab.textContent(),'Untitled 2')
  console.log('Refresh during startup and numbered draft titles passed')
  assert.deepEqual(errors,[])
}finally{
  await browser?.close()
  await server?.close()
  await rm(home,{recursive:true,force:true})
}
