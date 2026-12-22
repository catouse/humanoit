import {Vector3} from 'three'
import {smooth} from '../math/mesh.js'

// A ring is defined by connectivity, not by distance in the bent pose.
// Keep a Jacobi buffer so the result cannot depend on vertex order.
function oneRings(body,nodes){
  const f=body.triangles
  for(let i=0;i<f.length;i++){
    const node=nodes.get(f[i])
    if(node)node.links.push(3*f[i%3===2?i-2:i+1])
  }
  return [...nodes.values()].filter(node=>node.links.length)
}

function fair(p,patch,passes,amount){
  const v=new Vector3()
  for(let step=0;step<passes;step++){
    for(const {i,links,w,next} of patch){
      next.set(0,0,0)
      for(const k of links)next.add(v.fromArray(p,k))
      next.multiplyScalar(1/links.length).lerp(v.fromArray(p,i),1-w*amount)
    }
    for(const {i,next} of patch)next.toArray(p,i)
  }
}

// Only the heel-sit preview drives the upper legs into this deep fold.
// Fair the denser anterior hip crease in the canonical anchor chart,
// leaving the seat and the supporting surface behind the thigh alone.
export function seatedCrease(body){
  const {anchor}=body,nodes=new Map()
  for(let i=0;i<anchor.length;i+=3){
    const y=anchor[i+1]
    if(y<=.68||y>=.935)continue
    const w=smooth(.68,.765,y)*smooth(.935,.845,y)*smooth(-.01,.042,anchor[i+2])*smooth(.112,.045,Math.abs(anchor[i]))
    if(w)nodes.set(i/3,{i,w,links:[],next:new Vector3()})
  }
  const patch=oneRings(body,nodes)
  return ({positions,kneel})=>{
    const bend=smooth(97,154,kneel.angle)
    if(bend)fair(positions,patch,24,.65*bend)
  }
}

// The back of the knee is ONE continuous patch. Pushing its upper and
// lower triangles apart independently folds the shared rim back through
// itself. Fair just its one-rings, then let the skin slide a short way
// along the two opposing faces. Never smooth across a contact in space.
export function kneeFold(body,rest,leg,index){
  const {calf,thigh,foot}=leg.ids
  const origin=new Vector3(),hip=new Vector3(),shin=new Vector3()
  function bisect(joints){
    origin.fromArray(joints,3*calf)
    hip.fromArray(joints,3*thigh).sub(origin).normalize()
    shin.fromArray(joints,3*foot).sub(origin).normalize()
    return hip.sub(shin)
  }
  const up=bisect(rest.joints).normalize()
  const {length}=leg.basis,sign=index?-1:1
  const v=new Vector3(),nodes=new Map()
  for(let i=0;i<body.anchor.length;i+=3){
    if(sign*body.anchor[i]<=0||body.anchor[i+1]>.67)continue
    v.fromArray(rest.positions,i).sub(origin)
    if(Math.abs(v.x)>.26*length)continue
    const t=v.dot(up)/length
    const w=smooth(-.185,-.02,t)*smooth(.25,.10,t)*smooth(.025,-.07,v.z/length)
    if(!w)continue
    // The posterior crease sits just proximal to the joint pivot.
    const slide=.01*length*w*Math.tanh(19*(t-.042))
    nodes.set(i/3,{i,w,slide,links:[],next:new Vector3()})
  }
  const patch=oneRings(body,nodes)
  return (frame,gain)=>{
    const n=bisect(frame.joints)
    // The bisector has length 2 cos(bend/2). Fade in before a right
    // angle and use the current leg, not a fixed world-up separator.
    const amount=gain*smooth(1.76,1.43,n.length())
    if(!amount||!patch.length)return
    n.normalize()
    const p=frame.positions
    const delta=frame.footsie?null:new Float32Array(4*patch.length)
    if(delta)for(const [j,{i}] of patch.entries()){
      delta[4*j]=i
      for(let d=0;d<3;d++)delta[4*j+1+d]=p[i+d]
    }
    fair(p,patch,6+Math.round(4*(rest.calfPadding?.[index]??0)),.84*amount)
    for(const [j,{i,next,slide}] of patch.entries()){
      next.addScaledVector(n,amount*slide).toArray(p,i)
      if(delta)for(let d=0;d<3;d++)delta[4*j+1+d]-=p[i+d]
    }
    return delta
  }
}
