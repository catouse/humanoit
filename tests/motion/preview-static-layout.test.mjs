import {test} from 'node:test'
import assert from 'node:assert/strict'
import {samePreviewLayout} from '../../src/motion/preview-layout.js'
import {encodePreview} from '../../src/motion/preview-encode.js'

function layout(){
  return {meshes:[{
    id:'item',count:3,regions:['shell'],dyed:[],renderOrder:1,castShadow:true,
    index:Uint32Array.of(0,1,2),groups:[],
    attributes:{
      uv:{itemSize:2,array:Float32Array.of(0,0,1,0,0,1)},
      color:{itemSize:3,array:Float32Array.of(1,0,0,1,0,0,1,0,0)},
      strain:{itemSize:1,array:Float32Array.of(0,0,0)}
    }
  }]}
}

test('encoded sections distinguish changed UVs but reuse identical layouts',()=>{
  function capture(u){
    const source=layout().meshes[0]
    const {attributes,groups,id}=source
    attributes.uv.array[0]=u
    const positions=Float32Array.of(0,0,0,1,0,0,0,1,0)
    attributes.position={array:positions,itemSize:3,count:3}
    const geometry={attributes,groups,index:{array:source.index,version:0}}
    const mesh={geometry,material:[{name:'shell',vertexColors:false}]}
    const head={anchor:positions,teeth:positions,eyeLeft:positions,eyeRight:positions,lashes:positions,raw:positions}
    const frame={head,positions,joints:positions,rotations:Float32Array.of(0,0,0,1),dynamics:{loads:[]}}
    return encodePreview()(frame,[{mesh,id}]).layout
  }
  const first=capture(0)
  assert.equal(samePreviewLayout(first,capture(.5)),false)
  assert.equal(samePreviewLayout(first,capture(0)),true)
})

test('non-knit sections keep their own static attributes and material settings',()=>{
  const first=layout()
  for(const change of [
    m=>m.attributes.uv.array[0]=.5,
    m=>m.attributes.color.array[0]=.5,
    m=>m.dyed.push('shell'),
    m=>m.castShadow=false,
    m=>m.renderOrder++
  ]){
    const other=layout()
    change(other.meshes[0])
    assert.equal(samePreviewLayout(first,other),false)
  }
  const other=layout()
  other.meshes[0].attributes.strain.array[0]=1
  assert.equal(samePreviewLayout(first,other),true)
})
