import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readGLB} from '../../src/conform/geometry.js'
import {writeGlb} from '../../src/rig/sparse.js'

function fixture(scene){
  const bin=new Uint8Array(Float32Array.of(0,0,0,1,0,0,0,1,0).buffer)
  return writeGlb({
    asset:{version:'2.0'},scene,scenes:[{nodes:[0]},{nodes:[1]},{},{nodes:[0,1]}],
    nodes:[{name:'Fitted body',mesh:0,translation:[7,0,0]},
      {children:[2],translation:[1,0,0]},
      {name:'Selected',mesh:0,translation:[1,0,0]}],
    meshes:[{primitives:[{attributes:{POSITION:0}}]}],
    buffers:[{byteLength:36}],bufferViews:[{buffer:0,byteLength:36}],
    accessors:[{bufferView:0,componentType:5126,type:'VEC3',count:3,min:[0,0,0],max:[1,1,0]}]
  },bin)
}

test('choose among instances in the default scene before applying mesh name preferences',()=>{
  for(const scan of [true,false]){
    const selected=readGLB(fixture(1),{scan})
    assert.equal(selected.positions[0],200)
    assert.equal(selected.primitiveCount,1)
    for(const scene of [0,3,undefined])assert.equal(readGLB(fixture(scene),{scan}).positions[0],700)
    assert.throws(()=>readGLB(fixture(2),{scan}),/no triangle geometry/)
    assert.throws(()=>readGLB(fixture(4),{scan}),/default GLB scene/)
  }
})
