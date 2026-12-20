import {test} from 'node:test'
import assert from 'node:assert/strict'
import {translate,useLocale} from '../../src/app/i18n/engine.js'
import {base,findLocale,loadLocale,preferredLocale} from '../../src/app/i18n/locales.js'
import labels from '../../src/app/i18n/zh-CN.json' with {type:'json'}

test('English is the default and a language is used only when it is chosen',()=>{
  assert.equal(base,'en')
  assert.equal(preferredLocale(),'en')
  assert.equal(preferredLocale(null,undefined,''),'en')
  assert.equal(preferredLocale('fr-FR'),'en')
  assert.equal(preferredLocale('zh-CN'),'zh-CN')
  assert.equal(preferredLocale('ZH-cn'),'zh-CN')
  assert.equal(preferredLocale('unknown','zh-CN'),'zh-CN')
  assert.equal(findLocale('zh-CN').label,'简体中文')
  assert.equal(findLocale('xx'),null)
  assert.equal(findLocale(null),null)
})

test('navigation and translated phrases preserve values, units and shortcuts',async()=>{
  useLocale(await loadLocale('zh-CN'))
  for(const tab of ['Presets','Body','Face','Eyes','Hair','Hands','Feet','Style','Clothing','Pose','Dynamics','Animation']){
    assert.match(translate(tab),/\p{Script=Han}/u)
  }
  assert.equal(translate('  Height '),'  身高 ')
  assert.equal(translate('Save project (⌘S)'),'保存项目 (⌘S)')
  assert.equal(translate('Pin Upper Torso group'),'固定上躯干组')
  assert.equal(translate('Frame 3 / 25'),'第 3 帧，共 25 帧')
  assert.equal(translate('With sculpt 168.49 cm'),'雕刻后 168.49 cm')
  assert.equal(translate('Export Body · Test'),'导出 Body · Test')
})

test('unknown phrases and translated text survive repeated rendering',()=>{
  for(const text of ['Example.model.glb','https://example.org/Body','pose_01','constructor','__proto__','Body.humanoit','123.4 cm','#ABCDEF','']){
    assert.equal(translate(text),text)
  }
  for(const [key,value] of Object.entries(labels)){
    assert.ok(value.trim(),key)
    assert.equal(translate(key),value)
    assert.equal(translate(value),value)
  }
})

test('another language only needs a definition and a registry entry',async()=>{
  useLocale({id:'xx',label:'Test',catalog:{Height:'Tall','Pin Arm group':'Pin Arm gruppe'},rules:{suffixes:{' group':' gruppe'}}})
  assert.equal(translate('Height'),'Tall')
  assert.equal(translate('Pin Arm group'),'Pin Arm gruppe')
  assert.equal(translate('Weight'),'Weight')
  useLocale(null)
  assert.equal(translate('Height'),'Height')
  assert.equal((await loadLocale('zh-CN')).id,'zh-CN')
  assert.equal((await loadLocale('xx')).id,'en')
})
