// Maintainer conversion. Export only attachments, pose calibration and
// control deltas. The character mesh and the source rig stay local.
import {readEpic} from '../src/epic/archive.js'
import {footsieData} from '../src/platform/footsie.js'
import {readMountedFile} from '../services/package-store.mjs'
import {footCageMap} from '../src/extremities/foot-anatomy-map.js'
import {footTopology} from '../src/extremities/foot-residual.js'
import {registeredToeBase} from '../src/extremities/toe-base.js'
import {coverSearch} from '../src/extremities/foot-anatomy-cover.js'

export function footBinding(body,fit,atlas,links){
  const binding={topology:footTopology(body),sha256:fit.sha256}
  const tri=body.triangles
  // Store the starting corner, preserving winding and floating point order.
  const corners=new Map()
  for(let i=0;i<tri.length;i+=3){
    for(let j=0;j<3;j++){
      const a=tri[i+j],b=tri[i+(j+1)%3],c=tri[i+(j+2)%3]
      corners.set(a+','+b+','+c,i+j)
    }
  }
  for(const side of ['left','right']){
    const map=footCageMap(body,fit,side),search=coverSearch(fit,map)
    const cover={}
    for(const {id,pts,kind} of atlas.parts){
      const link=links.parts[id],list=cover[id]=[]
      let min=Infinity
      for(const gap of link.gap)min=Math.min(min,gap)
      for(const {k,a,b,c} of search.collect(pts,kind==='bone',min,link)){
        const key=(side==='left'?[a,b,c]:[a,c,b]).map(x=>x/3).join(',')
        const corner=corners.get(key)
        if(corner===undefined)throw Error('Foot coverage does not match character topology.')
        list.push(k,corner)
      }
    }
    search.dispose()
    const joints=fit[side].joints
    binding[side]={map:Array.from(map),cover,toeBase:registeredToeBase(body,side,fit),
      arm:[0,1,2].map(i=>joints[6+i]-joints[3+i])}
  }
  return binding
}

export async function makeFootBinding(){
  const body=await readEpic({bytes:await readMountedFile('Runtime/epic/form-v1.bin')})
  const data=await Promise.all(['fit','anatomy','coupling'].map(footsieData))
  return Buffer.from(JSON.stringify(footBinding(body,...data)))
}
