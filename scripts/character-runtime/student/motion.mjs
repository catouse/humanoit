import {fitConnections} from './center.mjs'

export function compactMotion(id,component,bones,vertices){
  const {model,info}=component
  const pose=id==='pose',layer=model.predictor
  if(!info.student[0].float||layer.decoder.BYTES_PER_ELEMENT!==4)throw Error('Full precision motion required')
  const apply=pose?(x,w,y)=>{
    for(let i=0;i<w.length;i++)y[model.rows[i]]+=x[model.columns[i]]*w[i]
  }:(x,w,y)=>{
    for(let i=0;i<vertices;i++)for(let j=model.offsets[i];j<model.offsets[i+1];j++)
      y[i]+=x[model.jointIds[j]]*w[j]
  }
  const {output,input,decoder}=fitConnections(layer,pose?215:bones,pose?bones*9:vertices,apply)
  const offsets=new Uint32Array((pose?bones*9:vertices)+1)
  for(const i of output)offsets[i+1]++
  for(let i=1;i<offsets.length;i++)offsets[i]+=offsets[i-1]
  info.student[0].rows=input.length
  const view=a=>Buffer.from(a.buffer,a.byteOffset,a.byteLength)
  component.weights=Buffer.concat([view(layer.encoder),view(decoder)])
  info.size=component.weights.length
  return {offsets,input}
}
