import {applyLowerLeg,lowerLeg} from '../extremities/lower-leg.js'
import {calfStiffness} from '../extremities/foot-response.js'
import {segments,ankleUnits,legBalance,solveAnkle} from './ankle-mechanics.js'
import {seatProbe} from './calf-surface-contact.js'
import {calfVolume} from './calf-volume.js'

// Integrate the relative plantar pressure over projected triangle area.
// This gives only a centre of pressure, not the magnitude of the force.
function soleArea(body,leg){
  const selected=new Set(leg.map.filter(i=>body.anchor[3*i+1]<.055))
  const faces=[],tri=body.triangles
  for(let i=0;i<tri.length;i+=3){
    if(selected.has(tri[i])&&selected.has(tri[i+1])&&selected.has(tri[i+2]))
      faces.push(tri[i],tri[i+1],tri[i+2])
  }
  return (p,pressure,forward)=>{
    if(!pressure)return
    let total=0,moment=0
    for(let i=0;i<faces.length;i+=3){
      const a=faces[i]*3,b=faces[i+1]*3,c=faces[i+2]*3
      const area=Math.abs((p[b]-p[a])*(p[c+2]-p[a+2])-(p[c]-p[a])*(p[b+2]-p[a+2]))
      for(let j=i;j<i+3;j++){
        const k=3*faces[j]
        if(p[k+1]>.025)continue
        const w=area*pressure[faces[j]]
        total+=w;moment+=forward(p[k],p[k+2])*w
      }
    }
    return total>1e-12?moment/total:undefined
  }
}

// A solve owns its history. Never modify the actor, its pose cache, or
// previously returned samples. All test controls are transient. Input can
// be a native clip or a captured pose with explicit measured loads.
export function calfMechanics(body,rest,side,quality){
  const index=side==='right'?1:0
  const leg=lowerLeg(body,rest,index)
  if(!leg)return
  const {basis}=leg
  const scale=Math.hypot(basis.front.x,basis.front.z)
  const forward=(x,z)=>(basis.front.x*x+basis.front.z*z)/scale
  const point=v=>[forward(v.x,v.z),v.y]
  const sole=soleArea(body,leg)
  const skin=new Set(leg.points.map(p=>p.k/3)),triangles=[]
  for(let i=0;i<body.triangles.length;i+=3){
    const a=body.triangles[i],b=body.triangles[i+1],c=body.triangles[i+2]
    if(skin.has(a)&&skin.has(b)&&skin.has(c))triangles.push(3*a,3*b,3*c)
  }
  const volume=calfVolume(leg,rest.calfPadding?.[index],quality)
  const [,,w,d]=leg.section(.65)
  const units=ankleUnits(basis.length,w*d/.00375,leg.layout.offsets)
  const foot=leg.ids.ball*3
  const length=Math.hypot(...Array.from(rest.joints.slice(foot,foot+3),(v,i)=>v-rest.joints[3*leg.ids.foot+i]))
  function solve(frame,{digits=frame.digits,mass=70,gravity=9.81,time,vertical,horizontal=0,
    cop,contacts,brace,command,probe,obstacles,iterations,acceleration,planar,actuator}={},prior){
    const p=frame.positions
    const {space,load}=leg.sample(frame,frame.dynamics?.loads??frame.footLoads)
    const ankle=point(space.ankle),knee=point(space.knee)
    const ball=[forward(frame.joints[foot],frame.joints[foot+2]),frame.joints[foot+1]]
    const angle=space.pitch-basis.pitch,flexion=space.flexion-basis.flexion
    const links=segments(mass,length,basis.length)
    const support=sole(p,frame.dynamics?.pressure??frame.footPressure,forward)
    const arm=cop??(support!=null?support-ankle[0]:(angle>.05?1:.34)*(ball[0]-ankle[0]))
    const force=vertical??load*mass*gravity*.5
    const input={ankle,knee,ball,gravity,time,contacts:contacts??[{p:[ankle[0]+arm,0],x:horizontal,y:force}],...planar}
    const last=prior?.owner===volume?prior:null
    const dt=time-last?.ankle.time
    const continuous=dt>0&&dt<=.12
    let balance=legBalance(links,input,last?.balance)
    const muscle=actuator??solveAnkle(units,{angle,knee:flexion,time,moment:balance.ankleLoad.moment,brace,command},last?.ankle)
    const positions=p.slice()
    // Subtract only the previous dynamic displacement. Keep artist edits,
    // fitted fat, folds, static definition, ankle and toes exactly as posed.
    const response=digits?.[side]?.calfResponse??digits?.calfResponse
    if(response&&p!==rest.positions)applyLowerLeg(body,rest,{...frame,positions},
      {[side]:{calfResponse:response}},frame.dynamics?.loads??frame.footLoads,undefined,{undo:true})
    // Rest shape already contains gravity in quiet stance. Apply only
    // the change in apparent weight, including shank COM acceleration.
    if(!acceleration){
      const vx=-balance.proximal.x/links.shank.mass
      const vy=-balance.proximal.y/links.shank.mass
      acceleration=['out','up','front'].map(key=>{
        const axis=space[key]
        return vx*forward(axis.x,axis.z)+vy*axis.y-gravity*basis[key].y
      })
    }
    const reference=positions.slice()
    const tissue=volume.simulate(positions,space,muscle,{stiffness:calfStiffness(digits,side),
      probe,obstacles,iterations,acceleration,previous:continuous?last.tissue:null,dt:continuous?dt:0})
    const toWorld=([x,y,z])=>space.out.clone().multiplyScalar(x).addScaledVector(space.up,y).addScaledVector(space.front,z)
    if(tissue.contact.reactions){
      const loads=tissue.contact.reactions.map(c=>{
        const [x,y]=point(toWorld(c.force))
        return {segment:'shank',p:point(toWorld(c.center).add(space.ankle)),x,y}
      })
      balance=legBalance(links,{...input,contacts:input.contacts.concat(loads)},last?.balance)
    }
    const tool=tissue.contact.center&&toWorld(tissue.contact.center).add(space.ankle)
    if(tool)tissue.interface=seatProbe(positions,triangles,tool,probe.radius??.027)
    return {owner:volume,reference,positions,ankle:muscle,balance,tissue,space,tool,arm,force}
  }
  return {leg,units,volume,solve}
}
