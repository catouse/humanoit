import {Quaternion} from 'three'
import {predict,predictSurface} from '../../../src/character/student.js'

// Discover each local network's effective inputs from its response to the
// global controls. The output order is the one used by the trained decoder.
export function discoverInputs(body){
  const x=new Float64Array(body.rawNames.length)
  const y=new Float64Array(3*body.vertexCount)
  const zero=predictSurface(body,x,y.slice())
  const groups=body.student.map(({vertices})=>({vertices,channels:[]}))
  for(let j=0;j<x.length;j++){
    x[j]=1
    predictSurface(body,x,y)
    x[j]=0
    for(const group of groups){
      for(const v of group.vertices){
        const i=3*v
        if(y[i]!==zero[i]||y[i+1]!==zero[i+1]||y[i+2]!==zero[i+2]){
          group.channels.push(j)
          break
        }
      }
    }
  }
  return groups
}

export function centerBody(body,originRaw,originMesh,originJoints){
  const input=originRaw.subarray(body.shapeCount)
  const predicted=predictSurface(body,originRaw,new Float64Array(originMesh.length))
  const joints=predict(body.jointPredictor,input,new Float64Array(originJoints.length))
  const difference=(values,rest)=>values.map((v,i)=>v-100*rest[i])
  return {originRaw,originMesh,originJoints,
    unfitMesh:difference(predicted,originMesh),unfitJoints:difference(joints,originJoints)}
}

// Joint constraints can be measured independently of pose. A unit motion
// isolates one parent, while a synthetic ramp identifies surface followers.
export function observeHelpers(vertexCount,jointCount,apply){
  const vertices=new Float64Array(vertexCount*3),joints=new Float64Array(jointCount*3)
  const parents=Array.from({length:jointCount},()=>[])
  for(let i=0;i<jointCount;i+=3){
    joints.fill(0)
    for(let c=0;c<3&&i+c<jointCount;c++)joints[3*(i+c)+c]=1
    apply(vertices,joints)
    for(let j=0;j<jointCount;j++)for(let c=0;c<3;c++){
      const weight=joints[3*j+c]
      if(weight)parents[j].push([i+c,weight])
    }
  }
  for(let i=0;i<vertexCount;i++)vertices[3*i]=i+1
  joints.fill(0)
  apply(vertices,joints)
  const surface=[],dependent=[]
  for(const [j,mix] of parents.entries()){
    if(joints[3*j])surface.push([joints[3*j]-1,j])
    else if(mix.length!==1||mix[0][0]!==j||mix[0][1]!==1)dependent.push([j,mix])
  }
  return {surface,dependent}
}

// Fit translation gains from multiple displacements along independent axes.
// A point outside the region never moves, irrespective of the direction.
export function measurePatches(model,project){
  const state=model.patches.map(()=>({weights:[],details:[],scale:1,
    quaternion:new Quaternion(),translation:[0,0,0]}))
  const responses={}
  for(const [i,patch] of model.patches.entries()){
    const slope=new Float64Array(model.mean.length/3)
    let energy=0
    for(const step of [[-7,5,17],[13,-19,3],[-11,23,-29],[31,37,41]]){
      state[i].translation=step
      const y=project(model,state,1)
      for(let c=0;c<3;c++){
        const x=step[c]*.1
        energy+=x*x
        for(let j=0;j<slope.length;j++)slope[j]+=x*y[3*j+c]
      }
    }
    state[i].translation=[0,0,0]
    const ids=[],gain=[]
    for(let j=0;j<slope.length;j++)if(slope[j]){
      ids.push(j*3)
      gain.push(slope[j]/energy)
    }
    if(ids.length!==patch.student.rows/3)throw Error('Incomplete region response '+ids.length+' vs '+patch.student.rows/3)
    responses[patch.id+'Ids']=Uint32Array.from(ids)
    responses[patch.id+'Weights']=Float32Array.from(gain)
  }
  return responses
}

// Recover the nonzero endpoints of a motion operator by applying each
// input through two independent latent predictions. Discard silent rows.
// The result is sorted by output and input, so additions are deterministic.
export function fitConnections(layer,inputs,outputs,apply){
  const {rows,rank,decoder}=layer
  const observations=[]
  const source=new Float64Array(inputs),target=new Float64Array(outputs)
  const signal=new Float64Array(rows)
  for(let k=0;k<rank;k++){
    const a=Math.sin(k+1)
    for(let i=0;i<rows;i++)signal[i]+=a*decoder[k*rows+i]
  }
  for(let j=0;j<inputs;j++){
    source[j]=1
    target.fill(0)
    apply(source,signal,target)
    for(let i=0;i<outputs;i++)if(target[i])observations.push([i,j])
    source[j]=0
  }
  observations.sort(([i,j],[a,b])=>i-a||j-b)
  const active=[]
  for(let i=0;i<rows;i++)if(signal[i])active.push(i)
  if(active.length!==observations.length)throw Error('Ambiguous motion response')
  const compact=new Float32Array(active.length*rank)
  for(let k=0;k<rank;k++)for(let i=0;i<active.length;i++)
    compact[k*active.length+i]=decoder[k*rows+active[i]]
  const output=Uint32Array.from(observations,x=>x[0]),input=Uint16Array.from(observations,x=>x[1])
  for(let trial=0;trial<4;trial++){
    source.forEach((_,i)=>source[i]=Math.cos(i+trial*.43))
    const check=new Float64Array(outputs)
    signal.fill(0)
    for(let k=0;k<rank;k++){
      const a=Math.cos((k+1)*(trial+1))
      for(let i=0;i<rows;i++)signal[i]+=a*decoder[k*rows+i]
    }
    target.fill(0)
    apply(source,signal,target)
    for(let i=0;i<active.length;i++)check[output[i]]+=signal[active[i]]*source[input[i]]
    if(!target.every((x,i)=>Math.abs(check[i]-x)<1e-10))throw Error('Unstable motion response')
  }
  return {output,input,decoder:compact}
}
