import {clamp} from '../math/mesh.js'
import {profile,shinBones} from '../extremities/lower-leg-contours.js'
import {tissueMesh} from './tissue-mesh.js'
import {bindContact} from './calf-contact.js'

const ids=['medial','lateral','soleus','anterior']
const lo=.10,hi=.94

// The core follows the shank; two active layers, a fascial sheet and a
// softer subcutaneous ring ending in a skin membrane surround it. Material
// coordinates keep the embedding independent of current pose and world up.
export function calfVolume(leg,padding=0,{sides=16,rows=16}={}){
  const {basis,layout,section}=leg
  const nodes=[],cells=[]
  const node=(j,i,r)=>4*(j*sides+(i+sides)%sides)+r
  for(let j=0;j<=rows;j++){
    const t=lo+(hi-lo)*j/rows
    const [cx,cz,rx,rz]=section(t)
    const [bx,bz,bw,bd]=section(t,true)
    const [tibia,fibula]=shinBones.map((shape,i)=>{
      const [u,v,w,d]=profile(shape[3],100*t)
      const shift=i?Math.max(0,-bz-.022*basis.length):0
      return [(bx+u*bw-cx)/rx,(bz+v*bd+shift-cz)/rz,w*bw/rx,d*bd/rz]
    })
    let nearest=Infinity,attachment
    const start=nodes.length
    for(let i=0;i<sides;i++){
      const angle=i*2*Math.PI/sides,a=Math.cos(angle),b=Math.sin(angle)
      const cover=.127+.16*padding
      for(const [ring,f] of [0,.45,1-cover,1].entries()){
        const u=(tibia[0]+tibia[2]*a)*(1-f)+a*f
        const z=(tibia[1]+tibia[3]*b)*(1-f)+b*f
        if(ring===1){
          const distance=((u-fibula[0])/fibula[2])**2+((z-fibula[1])/fibula[3])**2
          if(distance<nearest){nearest=distance;attachment=nodes.length}
        }
        const weights=ids.map(id=>{
          const path=layout.paths[id]
          if(t*100<path[0][0]||t*100>path.at(-1)[0])return 0
          const [x,y,w,d]=profile(path,t*100)
          return Math.exp(-.64*(((u-x)/(w+.14))**2+((z-y)/(d+.14))**2))
        })
        const sum=Math.max(1,weights.reduce((a,b)=>a+b,0))
        nodes.push({position:[cx+u*rx,t*basis.length,cz+z*rz],ring,
          weights:weights.map(x=>x/sum),skin:ring===3,fascia:ring===2,
          fixed:ring===0||j===0||j===rows})
      }
    }
    // The fibular shaft is narrower than the cell spacing. Constrain
    // the nearest deep node instead of fixing the overlying skin.
    if(nearest<5&&attachment>=start)nodes[attachment].fixed=true
  }
  // Six tets per annular brick. Always use the same diagonal on both
  // sides of a shared face, including the periodic cut at the back.
  for(let j=0;j<rows;j++)for(let i=0;i<sides;i++)for(let r=0;r<3;r++){
    const v=k=>node(j+(k>>2),i+((k>>1)&1),r+(k&1))
    for(const a of [1,2,4])for(const b of [1,2,4])if(a!==b)
      cells.push({ids:[v(0),v(a),v(a+b),v(7)],cover:r===2})
  }
  const mesh=tissueMesh(nodes,cells)
  const points=leg.points.map(({k,t,a,b,flux})=>{
    const j0=clamp((t-lo)*rows/(hi-lo),0,rows),j=Math.min(Math.floor(j0),rows-1)
    const i0=Math.atan2(b,a)*sides/(2*Math.PI),i=Math.floor(i0)
    const u=i0-i,v=j0-j
    const ids=[node(j,i,3),node(j,i+1,3),node(j+1,i,3),node(j+1,i+1,3)].map(i=>3*i)
    // flux accumulates twice the incident projected triangle areas, with
    // one third per vertex. Coincident seam copies do not add contact area.
    const w=[(1-u)*(1-v),u*(1-v),(1-u)*v,u*v]
    return {k,ids,w,area:Math.abs(flux)/6,p:[0,0,0]}
  })
  function simulate(positions,space,ankle,{stiffness=1,previous,dt=0,probe,obstacles,
    acceleration=[0,0,0],iterations=45}={}){
    const {up,front,out}=space
    for(const {p,k} of points){
      const x=positions[k]-space.ankle.x,y=positions[k+1]-space.ankle.y,z=positions[k+2]-space.ankle.z
      p[0]=x*out.x+y*out.y+z*out.z
      p[1]=x*up.x+y*up.y+z*up.z
      p[2]=x*front.x+y*front.y+z*front.z
    }
    const strain=new Float64Array(nodes.length),activation=new Float64Array(nodes.length)
    for(let i=0;i<nodes.length;i++){
      const n=nodes[i]
      for(let j=0;j<4;j++){
        const f=ankle.fibres[j],weight=n.weights[j]
        // The projected strain of a fascicle is not the axial strain of
        // the entire belly. The two ends are fixed by the bone constraints.
        strain[i]+=weight*clamp(.57*(1.075-f.ratio)+.22*f.activation,-.16,.32)
        activation[i]+=weight*f.activation
      }
    }
    let tool
    if(probe){
      const {angle=0,t=.63,radius=.027}=probe
      const [cx,cz]=section(t)
      tool={...probe,radius,origin:[cx,t*space.length,cz],axis:[Math.sin(angle),0,-Math.cos(angle)]}
    }
    const contact=bindContact(points,mesh.rest.length,tool,obstacles,previous)
    const solution=mesh.solve({activation,strain,stiffness,contact,iterations,previous,dt,acceleration})
    const x=solution.displacement
    let peak=0
    for(const {ids,w,k,p} of points){
      let a=0,b=0,c=0
      for(let i=0;i<4;i++){
        const l=ids[i]
        a+=w[i]*x[l];b+=w[i]*x[l+1];c+=w[i]*x[l+2]
      }
      // Close the thin compliant interface at the displayed surface.
      // The reporting layer keeps the uncorrected cage/skin offset.
      if(contact){
        const q=contact.surface(p,a,b,c,solution.contact.depth)
        a=q[0];b=q[1];c=q[2]
      }
      peak=Math.max(peak,Math.sqrt(a*a+b*b+c*c))
      positions[k]+=out.x*a+up.x*b+front.x*c
      positions[k+1]+=out.y*a+up.y*b+front.y*c
      positions[k+2]+=out.z*a+up.z*b+front.z*c
    }
    solution.peak=peak
    return solution
  }
  return {simulate,mesh,nodes,node,sides,rows}
}
