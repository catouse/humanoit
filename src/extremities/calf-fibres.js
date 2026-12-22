import {clamp,smooth} from '../math/mesh.js'
import {profile} from './lower-leg-contours.js'

const names=['medial','lateral','soleus']
const slices=64
const mix=(a,b,f)=>a+(b-a)*f

// A low-resolution material cage for each belly. Keep this in the pose
// pipeline, not in the optional inspector: installing a study pack or opening
// a viewport must never change a saved character, export or cached motion.
function fibre(id,section,{paths,peaks}){
  const path=paths[id],peak=peaks[id]
  const deep=id==='soleus'
  const lift=new Float32Array(slices+1)
  const lo=path[0][0]/100,hi=path.at(-1)[0]/100
  const rows=Array.from({length:slices+1},(_,i)=>{
    const t=i/slices,at=clamp(t,lo,hi)
    const [x,z,w,d]=profile(path,Math.min(at*100,path.at(-1)[0]))
    const [,,rx,rz]=section(at)
    const radius=Math.sqrt(rx*rz*w*d)
    const weight=smooth(lo,peak,t)*smooth(hi,peak,t)
    return {t,x,z,w,d,radius,weight,shift:0,scale:1,lift:0}
  })
  // Contract along the fibres. Distribute the change in length between
  // neighbouring stations. The endpoints cannot move off their attachments.
  function update(drive,glide){
    const effort=deep?drive.soleus:drive.gastro
    const contraction=effort*(deep?.32:.36)
    const slide=(deep?-.32:1)*(.023*drive.slide+glide)
    for(const r of rows)r.shift=r.weight*(slide+contraction*(peak-r.t))
    for(let i=0;i<=slices;i++){
      const r=rows[i],a=rows[Math.max(i-1,0)],b=rows[Math.min(i+1,slices)]
      const stretch=1+(b.shift-a.shift)/(b.t-a.t)
      // Cross-sectional area * length stays constant. Compare to the
      // neutral thickness at the material station now under this skin point.
      r.scale=1/Math.sqrt(clamp(stretch,.55,1.8))
    }
    let j=0
    for(let i=0;i<=slices;i++){
      const r=rows[i]
      while(j<slices-1&&rows[j+1].t+rows[j+1].shift<r.t)j++
      const a=rows[j],b=rows[j+1]
      const u=(r.t-a.t-a.shift)/(b.t+b.shift-a.t-a.shift)
      lift[i]=mix(a.radius*a.scale,b.radius*b.scale,u)-r.radius
    }
    // Distribute a section's lift along neighbouring fascicles too.
    // Without this, a change in slope reads as a hard transverse ridge.
    for(let i=0;i<=slices;i++){
      const a=Math.max(0,i-2),b=Math.min(slices,i+2)
      rows[i].lift=(lift[a]+lift[b]+4*(lift[Math.max(i-1,0)]+lift[Math.min(i+1,slices)])+6*lift[i])/16
    }
  }
  return {rows,deep,update}
}

// Interpolate the same moving sections for the detailed atlas and the
// schematic inspector. No per-vertex integrator and no advancing on a seek.
export function fibreSample(layer,t,key){
  const k=clamp(t,0,1)*slices,i=Math.min(slices-1,Math.floor(k))
  return mix(layer.rows[i][key],layer.rows[i+1][key],k-i)
}

export function calfFibres(section,length,points,area,layout){
  const layers=names.map(id=>fibre(id,section,layout))
  const links=[]
  for(const p of points){
    p.lift=0
    for(const layer of layers){
      const k=p.t*slices,i=Math.min(slices-1,Math.floor(k)),u=k-i
      const a=layer.rows[i],b=layer.rows[i+1]
      if(!a.weight&&!b.weight)continue
      // A broad deep soleus transmits more through its exposed margins.
      // The paired superficial heads push primarily along their own radii.
      const x=mix(a.x,b.x,u),z=mix(a.z,b.z,u)
      const w=mix(a.w,b.w,u),d=mix(a.d,b.d,u)
      const dx=(p.a-x)/(w+.22),dz=(p.b-z)/(d+.23)
      const gain=layer.deep?.46+.87*p.a*p.a:1.55
      const weight=gain*Math.exp(-.77*(dx*dx+dz*dz))
      if(weight>.002)links.push({p,a,b,u,weight})
    }
  }
  function update(drive,glide=0){
    for(const layer of layers)layer.update(drive,glide/length)
    return layers
  }
  function push(drive,glide){
    update(drive,glide)
    for(const p of points)p.lift=0
    for(const {p,a,b,u,weight} of links)p.lift+=weight*mix(a.lift,b.lift,u)
    // Redistribute under the fascia. Do not turn a local contraction into
    // net inflation, even on meshes with very uneven sampling.
    let flux=0
    for(const p of points)flux+=p.flux*p.lift
    for(const p of points)p.lift-=p.balance*flux/area
  }
  return {update,push}
}
