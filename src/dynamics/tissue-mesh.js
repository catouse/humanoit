// Deformable tetrahedra in a co-rotating material frame. All quantities
// are SI. A corotating *displacement* field also works on an irregular
// render mesh: neither triangle density nor camera pose sets the modulus.
const dot=(a,b)=>{
  let s=0
  for(let i=0;i<a.length;i++)s+=a[i]*b[i]
  return s
}

// Limited-memory BFGS, with a diagonal compliance for the first direction.
// Backtrack on the *actual* nonlinear energy, rejecting inverted cells.
// Keep no multipliers across frames (a seek must be reproducible).
function minimize(start,diagonal,evaluate,iterations){
  const n=start.length,vector=()=>new Float64Array(n)
  let x=start.slice(),trial=vector(),g=vector(),next=vector()
  const d=vector(),pairs=Array.from({length:5},()=>({s:vector(),y:vector()}))
  let count=0,energy=evaluate(x,g),step=0,change=Infinity
  const add=(a,b)=>{for(let i=0;i<n;i++)d[i]+=a*b[i]}
  for(;step<iterations;step++){
    d.set(g)
    for(let i=0;i<count;i++){
      const p=pairs[i]
      p.alpha=dot(d,p.s)/p.sy
      add(-p.alpha,p.y)
    }
    for(let i=0;i<n;i++)d[i]*=-diagonal[i]
    for(let i=count-1;i>=0;i--){
      const p=pairs[i]
      add(-p.alpha-dot(d,p.y)/p.sy,p.s)
    }
    const slope=dot(g,d)
    if(slope>=-1e-12)break
    let length=1,target
    for(;;){
      for(let i=0;i<n;i++)trial[i]=x[i]+length*d[i]
      target=evaluate(trial,next)
      if(target<=energy+.0001*length*slope)break
      length*=.5
      if(length<1e-8)break
    }
    if(length<1e-8)break
    const p=pairs.pop()
    for(let i=0;i<n;i++){
      p.s[i]=trial[i]-x[i];p.y[i]=next[i]-g[i]
    }
    p.sy=dot(p.s,p.y)
    if(p.sy>1e-15){pairs.unshift(p);count=Math.min(count+1,pairs.length)}
    else{pairs.push(p);count=Math.min(count,pairs.length-1)}
    change=energy-target;energy=target
    ;[x,trial]=[trial,x];[g,next]=[next,g]
    if(change<1e-11)break
  }
  return {x,steps:step,energy,change}
}

// Derivatives of six times signed volume. The sign is fixed by *rest*,
// not by the current pose. No division by a current edge length here.
function volume(p,a,b,c,d,g,t){
  const x=p[b]-p[a],y=p[b+1]-p[a+1],z=p[b+2]-p[a+2]
  const u=p[c]-p[a],v=p[c+1]-p[a+1],w=p[c+2]-p[a+2]
  const l=p[d]-p[a],m=p[d+1]-p[a+1],n=p[d+2]-p[a+2]
  const bx=v*n-w*m,by=w*l-u*n,bz=u*m-v*l
  const det=x*bx+y*by+z*bz
  if(!g)return det
  const j=det/t.rest
  if(j<=.05)return Infinity
  const cx=m*z-n*y,cy=n*x-l*z,cz=l*y-m*x
  const dx=y*w-z*v,dy=z*u-x*w,dz=x*v-y*u
  const ax=-bx-cx-dx,ay=-by-cy-dy,az=-bz-cz-dz
  if(!t.prepared){
    t.prepared=true
    t.grad=[[ax/det,ay/det,az/det],[bx/det,by/det,bz/det],[cx/det,cy/det,cz/det],[dx/det,dy/det,dz/det]]
    const k=t.k/(t.rest*t.rest)
    g[a]+=k*ax*ax;g[a+1]+=k*ay*ay;g[a+2]+=k*az*az
    g[b]+=k*bx*bx;g[b+1]+=k*by*by;g[b+2]+=k*bz*bz
    g[c]+=k*cx*cx;g[c+1]+=k*cy*cy;g[c+2]+=k*cz*cz
    g[d]+=k*dx*dx;g[d+1]+=k*dy*dy;g[d+2]+=k*dz*dz
    return
  }
  // Volumetric part of a compressible neo-Hookean energy. The
  // activation map has determinant one, so det(Fe) = det(F).
  const log=Math.log(j)
  const q=(t.k*log-t.mu)/(j*t.rest)
  g[a]+=q*ax;g[a+1]+=q*ay;g[a+2]+=q*az
  g[b]+=q*bx;g[b+1]+=q*by;g[b+2]+=q*bz
  g[c]+=q*cx;g[c+1]+=q*cy;g[c+2]+=q*cz
  g[d]+=q*dx;g[d+1]+=q*dy;g[d+2]+=q*dz
  return (.5*t.k*log-t.mu)*log-1.5*t.mu
}

export function tissueMesh(nodes,cells){
  const n=3*nodes.length
  const rest=Float64Array.from(nodes.flatMap(v=>v.position))
  const weights=new Float64Array(n),mass=new Float64Array(n)
  const edges=[],tetrahedra=[],assembly=[],lookup=new Map()
  let initial=0
  for(const {ids,cover} of cells){
    const [a,b,c,d]=ids.map(i=>3*i)
    const v=volume(rest,a,b,c,d),size=Math.abs(v)/6
    if(!(size>1e-14))throw Error('Degenerate reference cell')
    initial+=size
    const t={a,b,c,d,rest:v,k:size*(cover?62000:105000),mu:0,prepared:false,grad:null}
    tetrahedra.push(t)
    volume(rest,a,b,c,d,weights,t)
    const entry={t,ids,cover,shear:size*(cover?3400:8800),terms:[]}
    assembly.push(entry)
    for(const i of ids){
      for(let s=0;s<3;s++)mass[i*3+s]+=size*(cover?920:1050)/4
      for(const j of ids){
        if(i>=j)continue
        const key=i*nodes.length+j
        let edge=lookup.get(key)
        if(!edge){
          const a=i*3,b=j*3
          const l2=(rest[a]-rest[b])**2+(rest[a+1]-rest[b+1])**2+(rest[a+2]-rest[b+2])**2
          edge={a,b,l2,length:Math.sqrt(l2),sheet:0,k:0}
          edges.push(edge)
          lookup.set(key,edge)
        }
        // The reference gradients are constant in a linear tetrahedron.
        const ga=t.grad[ids.indexOf(i)],gb=t.grad[ids.indexOf(j)]
        entry.terms.push({edge,radial:-(ga[0]*gb[0]+ga[2]*gb[2]),axial:-ga[1]*gb[1]})
        const modulus=size/edge.l2
        if(nodes[i].ring===nodes[j].ring){
          if(nodes[i].skin)edge.sheet+=modulus*53000
          if(nodes[i].fascia)edge.sheet+=modulus*31000
        }
      }
    }
    t.grad=null
  }
  function solve({strain,activation,stiffness,contact,previous,dt,iterations,acceleration}){
    const rate=dt>0?1/dt:0
    const p=rest.slice(),diagonal=weights.slice(),dynamic=new Float64Array(n),goal=new Float64Array(n)
    const start=new Float64Array(n+1),inverse=new Float64Array(n+1)
    if(previous)start.set(previous.displacement)
    for(let i=0;i<n;i++){
      dynamic[i]=mass[i]*rate*rate
      goal[i]=start[i]+(previous?previous.velocity[i]*dt*Math.exp(-22*dt):0)
      diagonal[i]+=dynamic[i]
    }
    // Active contraction along the proximal axis y. For stretch h the
    // radial stretch is 1/sqrt(h) so Fa preserves volume. Assemble
    // mu*V*||F Fa^-1||^2 / 2 over reference gradients. Since sum grad N_i
    // is zero this is an exact signed pair stencil, not length springs.
    for(const e of edges)e.k=0
    for(const {t,ids,cover,shear,terms} of assembly){
      const [a,b,c,d]=ids
      const active=cover?0:.25*(activation[a]+activation[b]+activation[c]+activation[d])
      const h=cover?1:1-.25*(strain[a]+strain[b]+strain[c]+strain[d])
      t.mu=shear*stiffness*(1+8*active)
      for(const {edge,radial,axial} of terms)edge.k+=t.mu*(h*radial+axial/(h*h))
    }
    // Keep each signed edge contiguous for repeated line-search passes.
    const stencil=new Float64Array(edges.length*5)
    let index=0
    for(const e of edges){
      stencil[index++]=e.a;stencil[index++]=e.b;stencil[index++]=e.k
      stencil[index++]=e.sheet;stencil[index++]=e.length
      for(let s=0;s<3;s++){
        const w=e.k+e.sheet*(rest[e.a+s]-rest[e.b+s])**2/e.l2
        diagonal[e.a+s]+=w;diagonal[e.b+s]+=w
      }
    }
    const report={}
    function evaluate(x,g,finish=false){
      let energy=0
      for(let i=0;i<n;i++){
        p[i]=rest[i]+x[i]
        const delta=x[i]-goal[i],force=mass[i]*acceleration[i%3]
        energy+=.5*dynamic[i]*delta*delta+x[i]*force
        g[i]=dynamic[i]*delta+force
      }
      g[n]=0
      for(let i=0;i<stencil.length;i+=5){
        const a=stencil[i]|0,b=stencil[i+1]|0,sheet=stencil[i+3]
        const u=p[a]-p[b],v=p[a+1]-p[b+1],w=p[a+2]-p[b+2]
        const l2=u*u+v*v+w*w
        let f=stencil[i+2]
        energy+=.5*f*l2
        if(sheet){
          const length=Math.sqrt(l2)
          if(length<1e-8)return Infinity
          const dl=length-stencil[i+4]
          f+=sheet*dl/length
          energy+=.5*sheet*dl*dl
        }
        g[a]+=f*u;g[a+1]+=f*v;g[a+2]+=f*w
        g[b]-=f*u;g[b+1]-=f*v;g[b+2]-=f*w
      }
      for(const t of tetrahedra){
        const value=volume(p,t.a,t.b,t.c,t.d,g,t)
        if(!Number.isFinite(value))return Infinity
        energy+=value
      }
      if(contact)energy+=contact.energy(x,g,finish?report:null)
      return energy
    }
    for(let i=0;i<n;i++)if(!nodes[Math.floor(i/3)].fixed)inverse[i]=1/diagonal[i]
    if(contact){
      start[n]=contact.initial
      inverse[n]=contact.compliance
    }
    const result=minimize(start,inverse,evaluate,iterations)
    const grad=new Float64Array(n+1)
    evaluate(result.x,grad,true)
    // A depth-controlled tool (like a fixed bone node) carries a
    // constraint reaction, not an error on a free degree of freedom.
    let minJ=Infinity,maxJ=0,final=0,residual=inverse[n]?Math.abs(grad[n]):0
    for(const t of tetrahedra){
      const j=volume(p,t.a,t.b,t.c,t.d)/t.rest
      minJ=Math.min(minJ,j);maxJ=Math.max(maxJ,j)
      final+=Math.abs(t.rest)*j/6
    }
    const displacement=result.x.slice(0,n),velocity=new Float64Array(n)
    for(let i=0;i<n;i++){
      if(inverse[i])residual=Math.max(residual,Math.abs(grad[i]))
      velocity[i]=(displacement[i]-start[i])*rate
    }
    return {displacement,velocity,positions:p,contact:report,steps:result.steps,
      residual,minJ,maxJ,volume:final/initial,energy:result.energy}
  }
  return {solve,rest,tetrahedra,edges}
}
