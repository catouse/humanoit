import test from 'node:test'
import assert from 'node:assert/strict'
import {prepareAtlas,restoreAtlas} from '../../scripts/character-runtime/atlas.mjs'
import {encodeOrder,decodeOrder} from '../../scripts/character-runtime/order.mjs'
import {weldUV} from '../../scripts/character-runtime/weld.mjs'

// Two separate cube charts. Every face has its own island so three UV
// corners and two edge points meet at each welded corner and edge.
function cubes(){
  const faces=[[0,3,2,1],[4,5,6,7],[0,1,5,4],[1,2,6,5],[2,3,7,6],[3,0,4,7]]
  const points=[],rows=[]
  for(const offset of [0,26]){
    const edges=new Map()
    const corners=[[0,0,0],[1,0,0],[1,1,0],[0,1,0],[0,0,1],[1,0,1],[1,1,1],[0,1,1]]
    const mean=ids=>[0,1,2].map(k=>ids.reduce((s,i)=>s+corners[i][k],0)/ids.length)
    const ring=[[0,0],[1,0],[1,1],[0,1]]
    const xyz=corners.slice()
    for(const [f,face] of faces.entries()){
      const u=.07*f+.0013*f*f,v=.06*offset/26+.00423*f*f
      const put=(i,x,y)=>rows.push({id:i+offset,uv:[u+.016*x,v+.02*y]})
      for(const [k,a] of face.entries()){
        const b=face[(k+1)%4],key=[a,b].sort().join()
        if(!edges.has(key)){
          edges.set(key,xyz.length)
          xyz.push(mean([a,b]))
        }
        const [x,y]=ring[k],[s,t]=ring[(k+1)%4]
        put(a,x,y)
        put(edges.get(key),(x+s)/2,(y+t)/2)
      }
      put(20+f,.5,.5)
    }
    for(const [x,y,z] of [...xyz,...faces.map(mean)])points.push(x+offset,y,z)
  }
  rows.sort((a,b)=>a.id-b.id)
  rows.at(-1).uv[0]+=1e-7
  return {base:Float32Array.from(points),uv:Float32Array.from(rows.flatMap(r=>r.uv)),baseIndex:Uint32Array.from(rows,r=>r.id)}
}

test('recovers UV seams and exact center rounding without storing the welded map',()=>{
  const input=cubes(),atlas=prepareAtlas(input,26)
  assert.deepEqual(Object.keys(atlas),['sizes','boundary','flags','exceptions'])
  assert.ok(atlas.exceptions.length>0&&atlas.exceptions.length<24)
  const {uv,baseIndex,parents}=restoreAtlas(input.base,atlas)
  assert.deepEqual(uv,input.uv)
  assert.deepEqual(baseIndex,input.baseIndex)
  assert.equal(parents.length,12)
  assert.throws(()=>restoreAtlas(input.base,{...atlas,exceptions:new Float32Array()}),/exceptions/)
  assert.throws(()=>weldUV(parents,uv.length/2,53),/expected/)
  parents[0].corners.reverse()
  assert.throws(()=>weldUV(parents,uv.length/2,52),/weldUV/)
})

test('order choices recover across a wrap and reject damaged or impossible choices',()=>{
  const ids=Uint32Array.from({length:24},(_,i)=>i)
  const parents=[{mids:[6,3,4,5],center:8},{mids:[7,0,1,2],center:9},{mids:[0,2,4,6],center:10},
    {mids:[13,14,15,12],center:20},{mids:[14,13,12],center:21}]
  const starts=Uint8Array.of(1,0,3,3,2)
  const bytes=encodeOrder(parents,ids,12,starts)
  assert.equal(bytes.length,1)
  assert.deepEqual(decodeOrder(parents,ids,12,bytes),starts)
  for(const invalid of [[],[255],[0,0]])assert.throws(()=>decodeOrder(parents,ids,12,invalid))
  starts[0]=0
  assert.throws(()=>encodeOrder(parents,ids,12,starts),/invalid starts/)
})
