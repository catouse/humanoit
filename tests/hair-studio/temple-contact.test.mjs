import test from 'node:test'
import assert from 'node:assert/strict'
import {RedFormat,RGFormat} from 'three'
import {settings,N,stride} from '../../src/hair-studio/curves.js'
import {strands} from '../../src/hair-studio/render.js'
import {scalpField,fromScalp,scalpOrigin,scalpProjectionGLSL} from '../../src/hair-studio/scalp-field.js'
import {headwearGLSL} from '../../src/hair-studio/headwear.js'

// Two synthetic side patches, each with a raised rim. No character assets.
function fixture(){
  const anchor=[],triangles=[]
  for(const sign of [-1,1]){
    const first=anchor.length/3
    for(let j=0;j<=16;j++)for(let i=0;i<=16;i++){
      const latitude=(j-8)*.04,azimuth=sign*(Math.PI/2+(i-8)*.04)
      const r=i===8&&j===8 ? .098 : .078,h=r*Math.cos(latitude)
      anchor.push(h*Math.sin(azimuth),scalpOrigin[1]+r*Math.sin(latitude),scalpOrigin[2]+h*Math.cos(azimuth))
      if(i&&j){
        const p=first+j*17+i
        triangles.push(p-18,p-17,p-1,p-17,p,p-1)
      }
    }
  }
  return scalpField({anchor,triangles})
}

test('unexpanded temple radii stay separate from the original clearance at both ears',()=>{
  const {data,surface,w,h}=fixture()
  assert.equal(surface.length,w*h)
  assert.notEqual(surface,data)
  for(const side of [-1,1]){
    const rim=Math.floor(w*(.5+.25*side)),row=h/2*w
    const forward=rim-3*side
    assert.ok(surface[row+rim]>surface[row+forward])
    assert.ok(data[row+forward]>surface[row+forward])
    assert.ok(data[row+rim]>=surface[row+rim])
  }
})

test('strand-only views pack both radii once and legacy fields still bind a single channel',()=>{
  const full=fixture(),legacy=fromScalp(full.data)
  const before=full.data.slice()
  const groom={...settings('bob'),density:1,renderMode:'strands',strandDetail:true}
  const out=new Float32Array(stride)
  for(let j=0;j<N;j++)out.set([.068,1.64-j*.002,.035],j*3)
  const fibers={out,ids:Uint16Array.of(0),shade:Float32Array.of(1)}
  for(const [field,strandOnly,enabled] of [[full,true,true],[legacy,true,false],[full,false,false],[null,true,false]]){
    const view=strands({strandOnly},{out},groom,field,fibers)
    try{
      const {material}=view.mesh,{skinRadius}=material.uniforms
      assert.equal(material.defines.SHORT_STRAND_CONTACT,enabled)
      assert.equal(skinRadius.value.format,enabled?RGFormat:RedFormat)
      const pixels=skinRadius.value.image.data
      if(enabled){
        assert.deepEqual(pixels.filter((_,i)=>!(i%2)),before)
        assert.deepEqual(pixels.filter((_,i)=>i%2),full.surface)
      }else if(field)assert.equal(pixels,field.data)
      view.update({groom:{...groom,strandDetail:false},hairColor:'#544130',shade:'studio'})
      assert.equal(material.defines.FINE_STRANDS,false)
      assert.equal(skinRadius.value.image.data,pixels)
    }finally{view.dispose()}
  }
  assert.deepEqual(full.data,before)
})

// HAIR_BROWSER=1 node --test tests/hair-studio/temple-contact.test.mjs
if(process.env.HAIR_BROWSER==='1')test('GPU contact preserves long hair, the ear rim, headwear and loose strands',async t=>{
  const {chromium}=await import('playwright-core')
  const browser=await chromium.launch({channel:'chrome'})
  t.after(()=>browser.close())
  const page=await browser.newPage()
  const {active,legacy,covered,protectedCovered}=await page.evaluate(({projection,headwear})=>{
    const gl=document.createElement('canvas').getContext('webgl2')
    function shader(type,source){
      const s=gl.createShader(type)
      gl.shaderSource(s,source);gl.compileShader(s)
      if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s))
      return s
    }
    const samples=[]
    for(const sign of [-1,1])for(const [x,y,z,length] of [
      [.066,0,.027,.058], // short underlayer
      [.066,0,.027,.078], // length blend
      [.066,0,.027,.123], // long lock
      [.071,-.012,.014,.05], // forward edge of the ear collider
      [.071,-.012,-.008,.05], // centre of the ear
      [.075,0,.027,.05], // at the surface, not buried
      [.061,.036,.027,.05], // high on the temple
      [.1,0,.03,.05] // already clear
    ])samples.push(sign*x,y,z,length)
    const n=samples.length/4
    const texture=gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D,texture)
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RG8,1,1,0,gl.RG,gl.UNSIGNED_BYTE,Uint8Array.of(116,102))
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST)
    const source=gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER,source)
    gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(samples),gl.STATIC_DRAW)
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0,4,gl.FLOAT,false,0,0)
    const output=gl.createBuffer()
    gl.bindBuffer(gl.TRANSFORM_FEEDBACK_BUFFER,output)
    gl.bufferData(gl.TRANSFORM_FEEDBACK_BUFFER,n*4,gl.STREAM_READ)
    gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER,0,output)
    function run(enabled,hat){
      const p=gl.createProgram()
      gl.attachShader(p,shader(gl.VERTEX_SHADER,`#version 300 es
        precision highp float;
        #define FINE_STRANDS
        ${enabled?'#define SHORT_STRAND_CONTACT':''}
        layout(location=0) in vec4 testPoint;
        out float result;
        uniform highp sampler2D skinRadius;
        const vec3 skinOrigin=vec3(0.,1.61,.01);
        float fiberLength;
        ${headwear}
        ${projection}
        void main(){
          vec3 r=testPoint.xyz;
          fiberLength=testPoint.w;
          result=length(projectScalp(r+skinOrigin,r,length(r),.0028)-skinOrigin);
          gl_Position=vec4(0.,0.,0.,1.);
        }`))
      gl.attachShader(p,shader(gl.FRAGMENT_SHADER,'#version 300 es\nprecision highp float;out vec4 c;void main(){c=vec4(1.);}'))
      gl.transformFeedbackVaryings(p,['result'],gl.INTERLEAVED_ATTRIBS)
      gl.linkProgram(p)
      if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(p))
      gl.useProgram(p)
      gl.uniform4f(gl.getUniformLocation(p,'hairCover'),0,0,0,hat ? .004 : 0)
      gl.enable(gl.RASTERIZER_DISCARD)
      gl.beginTransformFeedback(gl.POINTS)
      gl.drawArrays(gl.POINTS,0,n)
      gl.endTransformFeedback()
      const out=new Float32Array(n)
      gl.getBufferSubData(gl.TRANSFORM_FEEDBACK_BUFFER,0,out)
      if(gl.getError()!==gl.NO_ERROR)throw Error('Contact probe failed')
      return Array.from(out)
    }
    return {active:run(true,false),legacy:run(false,false),covered:run(true,true),protectedCovered:run(false,true)}
  },{projection:scalpProjectionGLSL,headwear:headwearGLSL})
  assert.deepEqual(covered,protectedCovered)
  for(const i of [0,8]){
    assert.ok(Math.abs(active[i]-.08008)<1e-6)
    assert.ok(active[i]<active[i+1]&&active[i+1]<legacy[i+1])
    assert.ok(Math.abs(legacy[i]-(.2*116/255+.0028))<1e-6)
    assert.deepEqual(active.slice(i+2,i+8),legacy.slice(i+2,i+8))
  }
})
