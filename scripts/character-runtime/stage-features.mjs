// Stage only the three verified, ready-to-use objects. Source and destination
// are explicit so the running editor never consults a machine installation.
import {mkdir,realpath,writeFile} from 'node:fs/promises'
import {join,resolve,sep} from 'node:path'
import {readVerified} from '../../services/package-store.mjs'
import {managed} from '../../services/package-catalog.mjs'
import {featureObjects} from '../../services/feature-objects.mjs'
const [source,home]=process.argv.slice(2)
if(!source||!home)throw Error('Supply a verified models directory and the private preview home.')
const folder=resolve(home,'PrivateAssets/Library')
const checkout=await realpath(new URL('../../',import.meta.url))
if(folder.startsWith(checkout+sep)||await realpath(home)!==resolve(home))throw Error('Expected a private preview home outside the checkout.')
await mkdir(folder,{recursive:true,mode:0o700})
if(await realpath(folder)!==folder)throw Error('Unexpected library directory')
for(const [id,pin] of Object.entries(featureObjects)){
  const data=await readVerified(source,managed[id].path,pin)
  try{await writeFile(join(folder,pin.sha256),data,{flag:'wx',mode:0o600})}
  catch(error){if(error.code!=='EEXIST')throw error}
  await readVerified(folder,pin.sha256,pin)
  console.log(pin.title,data.length)
}
