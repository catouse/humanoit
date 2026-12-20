// A single user-selected sibling can restore missing identity attachments.
// Never scan private folders, update an original, or write inside a checkout.
import {readFile,realpath,stat,writeFile} from 'node:fs/promises'
import {basename,dirname,join,resolve} from 'node:path'
import {createHash} from 'node:crypto'
import {strFromU8,strToU8,unzipSync,zipSync} from 'fflate'
import {recoverSources} from '../../src/app/legacy-project.js'

const [input,reference,output]=process.argv.slice(2)
if(!input||!reference||!output?.endsWith('.humanoit'))
  throw Error('Usage: npm run projects:recover -- original.forma rigged-copy.forma output.humanoit')
const directory=await realpath(dirname(resolve(output)))
const repo=await realpath(new URL('../..',import.meta.url))
if(directory===repo||directory.startsWith(repo+'/'))throw Error('Choose a private destination outside the checkout.')

async function open(path){
  if((await stat(path)).size>256e6)throw Error('Project too large.')
  let total=0
  const files=unzipSync(await readFile(path),{filter:f=>{
    if(!/^(project\.json|faces\.json|lips\.json|wardrobe\.json|assets\/[a-f0-9]{64})$/.test(f.name))
      throw Error('Unrecognized project entry.')
    total+=f.originalSize
    if(total>350e6||f.name==='project.json'&&f.originalSize>2700000)throw Error('Project too large.')
    return true
  }})
  return {doc:JSON.parse(strFromU8(files['project.json'])),files}
}
const original=await open(input),source=await open(reference)
if(original.doc.rig)throw Error('Open a rigged project directly in the editor.')
const doc=await recoverSources(original.doc,source.doc)
const files=original.files
for(const slot of ['body','face']){
  const item=doc.attachments[slot]
  if(!item)continue
  const key='assets/'+item.id,asset=source.files[key]
  if(!asset||createHash('sha256').update(asset).digest('hex')!==item.id)throw Error('Incomplete character source.')
  files[key]=asset
}
files['project.json']=strToU8(JSON.stringify(doc))
const bytes=zipSync(files,{level:1})
if(bytes.length>256e6||Object.values(files).reduce((sum,b)=>sum+b.length,0)>350e6)throw Error('Recovered project exceeds editor limits.')
await writeFile(join(directory,basename(output)),bytes,{flag:'wx',mode:0o600})
console.log('Recovered a new project copy. Both inputs are unchanged.')
