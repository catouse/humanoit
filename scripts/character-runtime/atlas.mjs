import {splitRegions,findLoops} from './topology.mjs'
import {weldUV} from './weld.mjs'

// Search neutral center positions sorted along X. Stop in either direction
// once the X distance by itself exceeds the best full 3D distance.
function centerSearch(base,baseIndex,centers){
  const x=i=>base[3*baseIndex[i]]
  const ids=centers.slice().sort((a,b)=>x(a)-x(b))
  return mids=>{
    const mean=[0,1,2].map(k=>mids.reduce((s,i)=>s+base[3*baseIndex[i]+k],0)/mids.length)
    let lo=0,hi=ids.length
    while(lo<hi){
      const i=(lo+hi)>>1
      if(x(ids[i])<mean[0])lo=i+1
      else hi=i
    }
    let best=Infinity,id=-1
    for(const step of [-1,1]){
      for(let j=lo+(step<0?-1:0);j>=0&&j<ids.length;j+=step){
        const i=ids[j],k=3*baseIndex[i],dx=(x(i)-mean[0])**2
        if(dx>best)break
        const d=dx+(base[k+1]-mean[1])**2+(base[k+2]-mean[2])**2
        if(d<best){best=d;id=i}
        else if(d===best)id=-1
      }
    }
    if(id<0)throw Error('No unique neutral face center')
    return id
  }
}

// Approximate the original six-decimal grid. The input layout stores V
// after a vertical flip. Exact exceptions are measured at import.
function predict(uv,loop,axis){
  const ring=[...loop.corners,...loop.mids]
  const sum=ring.reduce((s,i)=>s+Math.round(1e6*uv[2*i+axis]),0)
  const value=Math.round(sum/ring.length)/1e6
  return Math.fround(axis?1-Math.fround(1-value):value)
}

function infer(base,{sizes,boundary}){
  if(sizes.length!==6||!sizes.every(n=>n>0&&n<=base.length))throw Error('Unexpected atlas groups')
  const uv=new Float32Array(2*sizes.reduce((a,b)=>a+b))
  let index=0,at=0
  const groups=Array.from(sizes,n=>Array.from({length:n},()=>index++))
  const [corners,mids,centers]=[0,1,2].map(k=>groups[k].concat(groups[k+3]))
  for(const group of [0,1,3,4]){
    const n=2*sizes[group]
    uv.set(boundary.subarray(at,at+n),2*groups[group][0])
    at+=n
  }
  if(at!==boundary.length||!uv.every(Number.isFinite))throw Error('Invalid atlas boundary')
  const loops=findLoops(uv,corners,mids)
  if(loops.length!==centers.length)throw Error('Unexpected UV loop count')
  // Centers are singletons. Assigning them temporarily in arbitrary order
  // cannot affect welds. Only the boundary half-edges determine seams.
  const baseIndex=weldUV(loops.map((loop,i)=>({...loop,center:centers[i]})),uv.length/2,base.length/3)
  const nearest=centerSearch(base,baseIndex,centers)
  const parents=loops.map(({corners,mids})=>({corners,mids,center:nearest(mids)})).sort((a,b)=>a.center-b.center)
  for(const [i,p] of parents.entries()){
    if(p.center!==centers[i])throw Error('Non-bijective face center match at '+i)
    for(let h=0;h<2;h++)uv[2*p.center+h]=predict(uv,p,h)
  }
  return {uv,baseIndex,parents}
}

export function prepareAtlas(input,headCount){
  const groups=splitRegions(input,headCount).flat()
  const sizes=Uint32Array.from(groups,g=>g.length)
  const boundary=Float32Array.from([0,1,3,4].flatMap(k=>groups[k].flatMap(i=>[input.uv[2*i],input.uv[2*i+1]])))
  const {uv,parents}=infer(input.base,{sizes,boundary})
  const flags=new Uint8Array(Math.ceil(parents.length*2/8)),values=[]
  for(const [i,p] of parents.entries())for(let h=0;h<2;h++){
    const k=2*p.center+h,j=2*i+h
    if(!Object.is(uv[k],input.uv[k])){
      flags[j>>3]|=1<<(j%8)
      values.push(input.uv[k])
    }
  }
  return {sizes,boundary,flags,exceptions:Float32Array.from(values)}
}

export function restoreAtlas(base,atlas){
  const {uv,parents,baseIndex}=infer(base,atlas)
  const {flags,exceptions}=atlas
  if(flags.length!==Math.ceil(parents.length/4))throw Error('Invalid UV flags')
  let at=0
  for(const [i,p] of parents.entries())for(let h=0;h<2;h++){
    const j=2*i+h
    if(flags[j>>3]&(1<<(j%8)))uv[2*p.center+h]=exceptions[at++]
  }
  if(at!==exceptions.length||!uv.every(Number.isFinite))throw Error('Invalid UV exceptions')
  return {uv,parents,baseIndex}
}
