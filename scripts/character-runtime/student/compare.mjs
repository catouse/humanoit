// Isolated local models exchange only transient arrays in memory. Persist
// numerical error summaries, never images, mesh samples or project edits.
import assert from 'node:assert/strict'
import {chromium} from 'playwright-core'
import {studentFiles} from '../../../src/character/components.js'
const petite=process.argv.includes('--anime')?'anime':process.argv.includes('--petite')?'asian':null
const sameModel=process.argv.includes('--same-model')
const [a='5991',b='5995',seed='231177']=process.argv.slice(2).filter(arg=>arg!=='--stress'&&arg!=='--same-model'&&arg!=='--petite'&&arg!=='--anime')
assert.match(seed,/^\d+$/)
for(const port of [a,b])assert.match(port,/^\d{4,5}$/)
assert.notEqual(a,b)
const origin=port=>'http://127.0.0.1:'+port
const teacher=origin(a),student=origin(b)
const browser=await chromium.launch({channel:'chrome'})
try{
  const page=await browser.newPage(),files=new Set(),errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.route('**/*',r=>{
    const u=new URL(r.request().url())
    if(![teacher,student].includes(u.origin))return r.abort()
    if(u.pathname==='/student-check')return r.fulfill({contentType:'text/html',body:'<!doctype html><body></body>'})
    if(u.origin===student&&u.pathname.includes('/character-runtime/'))files.add(u.pathname.split('/').at(-1))
    return r.continue()
  })
  await page.goto(student+'/student-check')
  await page.evaluate(src=>new Promise(resolve=>{
    const f=document.createElement('iframe')
    f.onload=()=>resolve(true);f.src=src;document.body.append(f)
  }),teacher+'/student-check')
  async function init({student,reference,sameModel,petite}){
    const {loadEpic}=await import('/src/epic/index.js')
    const {readFaceFitModel}=await import('/src/conform/face-fit-model.js')
    const body=await loadEpic({native:true}),head=await body.enableHead(),fit=await readFaceFitModel()
    const expectStudent=!reference||sameModel
    if(!!body.student!==expectStudent||!!fit.patches[0].student!==expectStudent)throw Error('Unexpected model')
    const lashes=head.lashes.map(x=>x.id),relief=head.reliefCount
    const faces=head.controls.map(({id,min,max})=>({id,min,max}))
    const controls=body.controls.filter(c=>!c.diagnostic).map(({id,min,max})=>({id,min,max}))
    const worker=new Worker('/src/epic/measurement-worker.js',{type:'module'})
    function ask(msg){
      return new Promise((resolve,reject)=>{
        const timer=setTimeout(()=>reject(Error('Measurement timeout')),30000)
        worker.onerror=e=>{clearTimeout(timer);reject(Error(e.message))}
        worker.onmessage=({data})=>{
          clearTimeout(timer)
          if(data.error)reject(Error(data.error))
          else resolve(data)
        }
        worker.postMessage(msg)
      })
    }
    if(!(await ask({root:location.origin+'/'})).ready)throw Error('Measurement worker failed')
    let starter,calculate,initial
    if(petite){
      const {stateFor}=await import('/src/app/runtime.js')
      calculate=(await import('/src/app/models.js')).calculate
      starter=stateFor(petite,'epic')
      if(starter.preset!==petite)throw Error('Unexpected preset')
      if(!reference&&body.originRaw){
        if(body.student.some(l=>l.bias||!l.center)||body.jointPredictor.bias||
           !body.originRaw.every((x,i)=>x===Math.fround(starter.sourceRaw[i])))throw Error('Invalid centered profile')
      }
      if(starter.sourceRaw?.length!==body.rawNames.length||!starter.detail.survey||
         (!reference&&!body.originRaw))throw Error('Missing Petite starter')
    }
    async function run({id,pose='t',values={},settings={},gesture}){
      let solved
      if(gesture)solved=(await ask({id:gesture,targets:values,prior:new Float32Array(starter?.sourceRaw??body.rawNames.length)})).raw
      const s=starter&&{...starter,pose:id==='starter'?starter.pose:pose,targets:values,head:{...starter.head,...settings},solved}
      if(id==='reopen'){
        const {normalizeProject}=await import('/src/app/storage.js')
        Object.assign(s,normalizeProject(JSON.parse(JSON.stringify(s))))
        if(s.preset!==petite||!s.sourceRaw?.length)throw Error('Lost identity on reopen')
      }
      const m=starter?calculate(body,s):
        body.evaluate(values,pose,{reference:true,source:'neutral',head:settings,solved})
      if(starter&&id==='neutral'){
        initial=m.positions.slice()
      }
      if(starter&&id==='reset'&&!m.positions.every((v,i)=>v===initial[i]))throw Error('Petite reset drifted')
      return {positions:m.positions.slice(),joints:m.joints.slice(),rest:m.restPositions.slice(),measurements:Float64Array.from(m.values),raw:m.raw.slice(),
        ...(m.head?{lashes:m.head.lashes.slice(),teeth:m.head.teeth.slice(),left:m.head.eyeLeft.slice(),right:m.head.eyeRight.slice()}:{}),
        paths:Uint32Array.from(m.samples,tape=>tape.reduce((h,p)=>Math.imul(h^p[0]^p[1]^p[2],16777619),0)>>>0)}
    }
    if(reference)window.onmessage=async e=>{
      if(e.origin!==student||e.source!==parent||!e.ports[0])return
      try{
        const result=await run(e.data)
        e.ports[0].postMessage(result,Object.values(result).map(x=>x.buffer))
      }catch(error){e.ports[0].postMessage({error:String(error)})}
    }
    else window.runStudent=run
    return {faces,controls,lashes,relief,labels:body.contours.map(c=>c.name),metric:body.contours.map(c=>c.type!=='Semantic')}
  }
  const setup=await page.frames()[1].evaluate(init,{student,reference:true,sameModel,petite})
  const config=await page.evaluate(init,{student,reference:false,petite})
  assert.deepEqual(config.lashes,setup.lashes)
  assert.equal(config.relief,setup.relief)
  assert.deepEqual(config.faces,setup.faces)
  assert.deepEqual(config.controls,setup.controls)
  const result=await page.evaluate(async ({teacher,faces,controls,labels,metric,lashes,relief,seedValue,stress,petite})=>{
    const tasks=[{id:'neutral'}]
    for(const c of faces)for(const value of [c.min,c.max])
      tasks.push({id:'face/'+c.id+'/'+value,settings:{values:{[c.id]:value}}})
    for(const c of controls)for(const value of [c.min,c.max])
      tasks.push({id:'body/'+c.id+'/'+value,values:{[c.id]:value}})
    const poses=['t','a','relaxed','reach','squat','stride']
    let seed=seedValue
    const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296)
    function mix(list,count){
      const values={}
      for(let i=0;i<count;i++){
        const c=list[Math.floor(random()*list.length)]
        values[c.id]=c.min+(c.max-c.min)*(.15+.7*random())
      }
      return values
    }
    for(let i=0;i<120;i++){
      tasks.push({id:'mixed/'+i,values:mix(controls,3),pose:poses[i%6],
        settings:{values:mix(faces,8),expression:{jawOpen:.35*random(),smile:random()}}})
    }
    for(const c of controls){
      if(![0,15,21,4,28,10].includes(c.id)&&!['Lower Arm Length','Shoulder to Apex','Front Interscye Length'].includes(labels[c.id]))continue
      for(let i=0;i<15;i++){
        const value=c.min+(c.max-c.min)*(.15+.7*i/14)
        tasks.push({id:'drag/'+c.id+'/'+i,gesture:'control-'+c.id,values:{[c.id]:value}})
      }
    }
    if(stress){
      // Reverse each control mid-gesture with multiple lengths pinned.
      seed=65176
      const point=(c,v)=>c.min+(c.max-c.min)*v
      for(const c of controls){
        const pins=Object.fromEntries([0,4,1].map(id=>[id,point(controls.find(t=>t.id===id),.3+.4*random())]))
        for(let i=0;i<33;i++){
          const v=i<=16?.08+i*.0525:.92-(i-16)*.0525
          tasks.push({id:'pinned/'+c.id+'/'+i,gesture:'pinned-'+c.id,values:{...pins,[c.id]:point(c,v)}})
        }
      }
    }
    if(petite){
      for(const style of lashes)tasks.push({id:'lashes/'+style,settings:{lashes:style}})
      for(let i=1;i<=relief;i++)tasks.push({id:'relief/'+i,settings:{hfVariant:i,hfStrength:1.2,hfIterations:i%31}})
    }
    if(petite)tasks.push({id:'starter'},{id:'reopen',pose:'relaxed',values:mix(controls,2),settings:{values:mix(faces,3)}},{id:'reset'})
    const stats={},tapes={},lengths={maxMm:0,count:0}
    for(const spec of tasks){
      const ref=new Promise((resolve,reject)=>{
        const ch=new MessageChannel(),timer=setTimeout(()=>reject(Error(spec.id)),20000)
        ch.port1.onmessage=e=>{
          clearTimeout(timer);ch.port1.close()
          if(e.data.error)reject(Error(e.data.error))
          else resolve(e.data)
        }
        frames[0].postMessage(spec,teacher,[ch.port2])
      })
      const actual=await window.runStudent(spec),expected=await ref
      for(const key of Object.keys(expected)){
        if(key==='paths')continue
        const name=spec.id.split('/')[0]+'/'+key
        const s=stats[name]??={cases:0,n:0,sum:0,max:0,over01:0,over1:0}
        const x=expected[key],y=actual[key],geometry=key!=='measurements'&&key!=='raw'
        if(!x.length||x.length!==y.length)throw Error('Bad output '+key)
        s.cases++
        for(let i=0;i<x.length;){
          let d=0
          for(let j=0;j<(geometry?3:1);j++,i++)d+=(x[i]-y[i])**2
          d=Math.sqrt(d)*(geometry?1000:1)
          if(key==='measurements'&&metric[i-1]){
            lengths.count++
            if(d*10>lengths.maxMm)Object.assign(lengths,{maxMm:d*10,worst:spec.id,label:labels[i-1]})
          }
          if(key==='measurements'&&d>.01){
            const j=i-1
            const row=tapes[labels[j]]??={n:0,changedPath:0,pinned:0,max:0}
            row.n++
            if(actual.paths[j]!==expected.paths[j])row.changedPath++
            if(Object.hasOwn(spec.values??{},j))row.pinned++
            if(d>row.max){row.max=d;row.worst=spec.id}
          }
          if(!Number.isFinite(d))throw Error('Non-finite '+spec.id+' '+key)
          s.sum+=d*d;s.n++
          if(d>s.max){s.max=d;s.worst=spec.id}
          if(d>.1)s.over01++
          if(d>1)s.over1++
        }
      }
    }
    for(const s of Object.values(stats)){s.rms=Math.sqrt(s.sum/s.n);delete s.sum}
    return {count:tasks.length,stats,tapes,lengths}
  },{teacher,...setup,petite,stress:process.argv.includes('--stress'),seedValue:Number(seed)})
  assert.deepEqual(errors,[])
  for(const name of Object.values(studentFiles))assert.ok(files.has(name),name)
  assert.deepEqual([...files].filter(x=>/\.(v8|f32)$/.test(x)),[])
  if(sameModel)for(const [key,s] of Object.entries(result.stats))assert.equal(s.max,0,key+' '+s.worst)
  console.log(JSON.stringify(result,null,2))
}finally{await browser.close()}
