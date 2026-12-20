import test from 'node:test'
import assert from 'node:assert/strict'
import {sampleMeasurements,nextTapeVertex} from '../../src/epic/sampling.js'

test('a tape can walk through a shared vertex despite float32 endpoint rounding',()=>{
  // The plane through point 4 projects point 0 onto point 2. The only
  // downhill route crosses vertex 1 before following its outgoing edge.
  const data={
    vertexCount:5,triangles:new Uint32Array([0,1,3,1,2,3]),
    contours:[{type:'Circumference',vertex:[4,0],normal:[1,0,0]}]
  }
  const normals=new Float32Array([0,0,1,0,0,1,0,0,1,0,0,1,0,0,1])
  for(const x of [.1,.10000001,.0999999,.25]){
    const p=new Float32Array([-4,0,0,x,0,0,.8,0,0,-4,5,0,.8,5,0])
    const [tape]=sampleMeasurements(data,p,normals)
    assert.deepEqual(tape[1],[2,2,2,1,0,0],String(x))
  }
})

test('an edge tie within float32 precision keeps its anchor, a clear improvement moves it',()=>{
  const data={
    vertexCount:4,triangles:new Uint32Array([0,1,2]),
    contours:[{type:'Circumference',vertex:[3,0],normal:[1,0,0]}]
  }
  const normals=new Float32Array([0,0,-1,0,0,-1,0,0,-1,0,0,-1])
  function edge(height){
    const p=new Float32Array([0,0,0,2,1,0,2,-height,0,1,0,0])
    return sampleMeasurements(data,p,normals)[0][1].slice(0,2)
  }
  assert.deepEqual(edge(1),[0,1])
  assert.deepEqual(edge(1-2**-23),[0,1])
  assert.deepEqual(edge(.99),[2,0])
})

test('a near-endpoint hit continues from the shared vertex without moving the measurement',()=>{
  const points=Float32Array.of(0,135,-12,0,135,-14,1,134,-11)
  const e=2**-21
  const hit=Object.freeze([0,1,1,e,1-e,0])
  assert.equal(nextTapeVertex(points,hit),1)
  assert.equal(nextTapeVertex(points,[0,1,2,e,0,1-e]),0)
  assert.equal(nextTapeVertex(points,[0,1,1,1e-5,1-1e-5,0]),0)
  assert.equal(nextTapeVertex(points,[0,0,0,1,0,0]),0)
})
