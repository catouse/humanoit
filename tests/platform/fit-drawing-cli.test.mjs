import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,mkdir,rm,stat,symlink} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {options,check,loopbackOrigin,prepare,weakestRegions} from '../../scripts/fit/drawing.mjs'

const args=['--front','a.jpg','--out','/tmp/example']

test('drawing replay accepts only a local editor and explicit clean starting body',()=>{
  const config=options([...args,'--back','c.png','--side','b.jpg','--preset','asian','--native','--fixed'],
    'http://127.0.0.1:9000/editor?project=private')
  assert.equal(config.origin,'http://127.0.0.1:9000')
  assert.equal(config.preset,'asian')
  assert.deepEqual(config.inputs.map(i=>i.file),['a.jpg','b.jpg','c.png'])
  assert(!config.anime&&!config.calibrate)
  assert.equal(options(args).preset,'neutral')
  for(const origin of ['https://example.com','http://localhost.invalid','http://localhost@example.com',
    'file:///editor','http://user@localhost'])assert.throws(()=>loopbackOrigin(origin))
  for(const a of [[],['--side','s.png','--out','out'],[...args,'--preset','anime'],[...args,'--typo']])
    assert.throws(()=>options(a))
})

test('drawing outputs cannot reuse an existing directory or follow an alias into another checkout',async t=>{
  const temp=await mkdtemp(join(tmpdir(),'drawing-cli-'))
  t.after(()=>rm(temp,{recursive:true,force:true}))
  const dir=await prepare(join(temp,'private'))
  if(process.platform!=='win32')assert.equal((await stat(dir)).mode&0o077,0)
  await assert.rejects(prepare(dir),{code:'EEXIST'})
  await mkdir(join(dir,'.git'))
  await symlink(dir,join(temp,'alias'),process.platform==='win32'?'junction':'dir')
  await assert.rejects(prepare(join(temp,'alias','study')),/outside Git/)
})

test('incomplete scores fail and a camera-only gain with crossed fingers remains a warning',()=>{
  const row=full=>[{angle:'Front',full}]
  const report={registration:[{angle:'Front'}],before:row(.5),reprojected:row(.9),shared:row(.9),
    alternate:{crossedFingers:true},changed:0,planted:false,crossedFeet:true}
  assert.match(check(report).join(' '),/camera-only.*finger.*foot.*heel.*profile/)
  for(const shared of [[],row(null),row(NaN),[{angle:'Back',full:.9}]])
    assert.throws(()=>check({...report,shared}),/Incomplete/)
})

test('a strong aggregate leaves a weak finger visible without ranking missing observations',()=>{
  const rows=[{angle:'Back',full:.98,bands:[.95,null,.96,.98,.97,.91],leftHand:.94,rightHand:null,leftFingers:.71},
    {angle:'Side',full:.99,bands:[],wrist:.9,palm:.92}]
  const result=weakestRegions(rows)
  assert.equal(result.length,5)
  assert.deepEqual(result[0],{angle:'Back',region:'leftFingers',overlap:.71})
  assert.deepEqual(result.map(r=>r.region),['leftFingers','wrist','feet','palm','leftHand'])
  assert.equal(rows[0].rightHand,null)
})

test('visible outline agreement cannot silence a flat back, recessed chest or nape shelf',()=>{
  const row=full=>[{angle:'Front',full}]
  const report={registration:[{angle:'Front'}],before:row(.89),reprojected:row(.94),shared:row(.99),
    changed:4,planted:true,depth:{after:{torso:{chestLeadMm:-30,back:[{level:1,strip:{rangeMm:.4}}]},
      nape:{turn:{deg:81},maxStepMm:1}}}}
  assert.match(check(report).join(' '),/abdomen.*blade relief.*neck/)
  report.depth.after={torso:null,nape:null}
  assert.match(check(report).join(' '),/Incomplete torso.*Nape section unavailable/)
})
