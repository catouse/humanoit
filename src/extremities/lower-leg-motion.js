import {clamp} from '../math/mesh.js'

const unit=x=>clamp(x,0,1)
const approach=(start,end,dt,rise,fall=rise)=>end+(start-end)*Math.exp(-dt/(end>start?rise:fall))

// One immutable sample per leg and solver. Positions are in metres, angles
// in radians and time in seconds. These gains are visual, not measured EMG,
// blood flow or tendon forces. Never integrate across a seek or a loop cut.
export function calfStep(last,time,{space,drive,load,impact=0},settings,stiffness=1){
  const {pitch,flexion,hip,ankle}=space
  const next={time,pitch,flexion,hip:hip.y,ankle:ankle.y,load,impact,drive:{...drive},
    fall:0,brake:0,propel:0,glide:0,speed:0,fullness:0}
  const dt=time-last?.time
  if(!(dt>0&&dt<=.12))return next

  const support=unit(load)
  const rise=clamp((hip.y-last.hip)/dt,-4,4)
  const shift=clamp((ankle.y-last.ankle)/dt,-5,5)
  const bend=clamp((flexion-last.flexion)/dt,-8,8)
  const roll=clamp((pitch-last.pitch)/dt,-8,8)
  // A loaded lengthening calf can be active while braking. A turning
  // ankle in flight can still pose, but cannot produce a ground impulse.
  const transfer=unit(load-last.load)
  const landing=transfer*unit(last.fall/2.4)
  const strike=unit(impact-last.impact)
  next.fall=Math.max(0,-rise,-shift,last.fall*Math.exp(-dt/.045))*(1-support)
  next.brake=Math.max(landing,last.brake*Math.exp(-dt/.083),
    support*unit(-.38*rise+.12*bend-.085*roll))
  next.propel=support*unit(.52*rise-.075*bend+.12*roll)
  const work=.5*next.brake+.44*next.propel
  // Co-contraction during fast extension can occur without a plant.
  // Only an explicit contact cue supplies a separate external impulse.
  const brace=(1-support)*unit((-bend-3)/5)*(.25+.75*drive.lift)
  const target=next.drive
  // A bent knee puts more of the support response on soleus.
  target.gastro=unit(target.gastro+work*(.8-.55*drive.flex)+.28*brace+.39*impact)
  target.soleus=unit(target.soleus+work*(.87+.36*drive.flex)+.19*brace+.32*impact)
  target.anterior=unit(target.anterior+.17*brace+.18*impact)
  target.lateral=unit(target.lateral+.22*work+.21*impact)
  for(const key of ['gastro','soleus','anterior','lateral']){
    target[key]=approach(last.drive[key],target[key],dt,.031,.105)
  }
  target.achilles=.49*target.gastro+.51*target.soleus

  // Exact damped spring step. A landing displaces tissue towards the
  // ankle, then the motion reverses. Active tissue settles faster.
  const setting=(name,fallback)=>Number.isFinite(settings?.[name])?clamp(settings[name],0,200):fallback
  const inertia=setting('inertia',65)/65*setting('legs',100)*setting('softness',100)*.0001
  // Local stiffness changes the return time, not the impulse or activation.
  // Scale both rates by sqrt(k) to preserve the damping ratio.
  const rate=Math.sqrt(stiffness)
  const damping=(7+.1*setting('damping',70)+10*target.achilles)*rate
  const omega=(36+.16*setting('elasticity',100))*rate
  const decay=Math.exp(-damping*dt),c=Math.cos(omega*dt),s=Math.sin(omega*dt)
  const x=last.glide,v=last.speed
  const y=(v+damping*x)/omega
  // At low sample rates the contact may have occurred near the end of
  // the step. Never skip straight to the opposite phase on first touch.
  const age=Math.min(.022,dt)
  const impulse=-.34*Math.min(1.6,inertia)*Math.max(landing,strike)*Math.exp(-damping*age)
  const dx=impulse*Math.sin(omega*age)/omega
  if(inertia){
    next.glide=clamp(decay*(x*c+y*s)+dx,-.005,.005)
    next.speed=decay*(v*c-(omega*x+damping*y)*s)+impulse*Math.cos(omega*age)-damping*dx
  }
  target.slide=clamp((target.slide??0)+next.glide/.012,-1,1)

  // A small, slow fullness cue from repeated *movement*, not an inflation
  // on every pulse. Sustained standing must not accumulate this effect.
  const activity=unit((Math.abs(roll)+Math.abs(bend))*.25+Math.abs(rise))*
    unit(1.6*target.achilles+work)*support
  next.fullness=approach(last.fullness,activity,dt,85,155)
  return next
}
