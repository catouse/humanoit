import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readOBJ} from '../../src/conform/geometry.js'

test('a concave face keeps winding, UV corners and area on all three principal planes',()=>{
  const points=[[0,0],[1,.75],[2,0],[1,2]]
  for(const axis of [0,1,2])for(const direction of [1,-1])for(const start of [0,1,2,3]){
    const order=points.map((_,i)=>(start+direction*i+4)%4)
    const vertices=points.map(([x,y])=>{
      const p=[0,0,0]
      p[axis]=x;p[(axis+1)%3]=y
      return 'v '+p.join(' ')
    })
    const corners=order.map(i=>(i-4)+'/'+(4-i))
    const src=[...vertices,'vt 0 0','vt 0 1','vt 1 1','vt 1 0','f '+corners.join(' ')].join('\n')
    const {triangles,tex}=readOBJ(src)
    assert.deepEqual([...tex],[...triangles].map(i=>3-i))
    assert.equal(triangles.length,6)
    for(const k of [0,3]){
      const [[a,b],[c,d],[e,f]]=[...triangles.slice(k,k+3)].map(i=>points[i])
      assert.equal(((c-a)*(f-b)-(d-b)*(e-a))/2,direction*.625)
    }
  }
})

test('non-planar and near-collinear template faces keep the previous topology',()=>{
  const line=Float32Array.from({length:12},(_,i)=>.017*i)
  for(const points of [
    [[0,0,0],[2,0,1],[1,2,-2],[0,2,3]],
    [0,3,6,9].map(i=>line.slice(i,i+3))
  ]){
    const src=points.map(p=>'v '+p.join(' ')).join('\n')+'\nf 1 2 3 4'
    assert.deepEqual([...readOBJ(src).triangles],[0,1,2,0,2,3])
  }
})

test('a tilted concave polygon preserves winding and its cutout',()=>{
  const points=[[0,0],[3,0],[3,3],[2,3],[2,1],[1,1],[1,3],[0,3]]
  const verts=points.map(([x,y])=>'v '+[x,y,x+2*y].join(' ')).join('\n')
  for(const direction of [1,-1])for(let start=0;start<8;start++){
    const order=points.map((_,i)=>(start+direction*i+8)%8+1)
    const {triangles}=readOBJ(verts+'\nf '+order.join(' '))
    assert.equal(triangles.length,18)
    let area=0
    for(let i=0;i<18;i+=3){
      const [[x,y],[u,v],[a,b]]=[...triangles.slice(i,i+3)].map(k=>points[k])
      const signed=((u-x)*(b-y)-(v-y)*(a-x))/2
      assert.ok(signed*direction>0)
      area+=signed
    }
    assert.equal(area,7*direction)
  }
})

test('a convex quad keeps the template diagonal',()=>{
  const quad='v 0 0 0\nv 1 0 0\nv 1 1 0\nv 0 1 0\nf 1 2 3 4'
  assert.deepEqual([...readOBJ(quad).triangles],[0,1,2,0,2,3])
})
