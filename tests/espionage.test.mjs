import test from 'node:test'
import assert from 'node:assert/strict'
import {database} from './sqlite.mjs'
import {transportApi} from '../db/transport.mjs'
import {spyPlan} from '../shared/buildings.mjs'
import {createTravel} from '../shared/routes.mjs'
import {atlas} from '../shared/map.mjs'

function setup(){
  const db=database()
  const add=db.prepare('INSERT INTO cities(county,player,slot,name,founded) VALUES(?,?,?,?,?)')
  add.bind('Centre','owner',1,'Pine',100).run()
  add.bind('Centre','other',2,'Harbor',100).run()
  add.bind('Clinton','owner',1,'Oak',100).run()
  const api=async (now,body,status=body?201:200,player='owner')=>{
    const request=new Request('https://example.test/api/transport',body?{
      method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({id:crypto.randomUUID(),...body})
    }:{})
    const result=await transportApi(request,db,player,now,!!body?.garrison||!!body?.military||!!body?.level||body?.vehicle==='wagon'&&!body?.origin)
    const data=await result.json()
    assert.equal(result.status,status,data.error)
    return data
  }
  return api
}
const home=data=>data.cities.find(c=>c.mine&&c.county==='Centre')
const order=(military,quantity=1)=>({military,quantity,county:'Centre'})
const send={spy:'scouts',origin:'Centre',destination:'Centre',target:2,returned:1,skill:99}
test('Troops must be home and trained, never double-booked or sent to their own slot',async()=>{
  const api=setup()
  await api(100,send,409)
  await api(100,send,401,null)
  await api(100,{...send,spy:'invalid'},400)
  await api(100,order('barracks'))
  await api(145,order('scouts'))
  await api(164,send,409)
  await api(165,{...send,target:1},409)
  await api(165,{...send,target:5},409)
  await api(165,send,409,'stranger')
  const mission={...send,id:crypto.randomUUID()}
  const started=await api(165,mission)
  const m=started.intel.active[0]
  assert.equal(m.skill,10)
  assert.equal(m.observed,170)
  assert.equal(m.returned,175)
  assert.equal(m.report,null)
  assert.equal(m.detected,null)
  assert.equal(home(started).troops.scouts,0)
  await api(166,send,409)
  assert.equal((await api(174)).intel.reports.length,0)
  const after=await api(175)
  assert.equal(home(after).troops.scouts,1)
  assert.equal(after.intel.active.length,0)
  assert.equal(after.intel.reports[0].report.total,0)
  await api(176,mission,409)
  const practice=await api(176,{...send,destination:'Clinton',target:1})
  assert.equal(practice.intel.active[0].practice,1)
})
test('Report reflects time of observation even after later recruitment, upgrades, shipments and production',async()=>{
  const api=setup()
  const target=(t,action)=>api(t,action,action?201:200,'other')
  await api(100,order('barracks'))
  await target(100,order('barracks'))
  await api(145,order('scouts'))
  await target(145,order('infantry',3))
  await target(10000,{county:'Centre',good:'Iron',level:1})
  await target(10001,{county:'Centre',garrison:'station',kind:'infantry',quantity:3})
  await api(10030,send)
  const seen=home(await target(10035))
  await target(10036,{county:'Centre',garrison:'withdraw',kind:'infantry',quantity:2})
  await target(10036,order('cavalry'))
  await target(10036,{county:'Centre',good:'Lumber',level:1})
  await target(10036,{county:'Centre',vehicle:'wagon',id:crypto.randomUUID()})
  await target(10036,{vehicle:'wagon',origin:'Centre',destination:'Clinton',recipient:1,good:'Iron',amount:3})
  const result=await api(99999)
  const r=result.intel.reports[0].report
  assert.deepEqual(r.stock,seen.stock)
  assert.deepEqual(r.levels,seen.levels)
  assert.deepEqual(r.troops,seen.castle.stationed)
  assert.equal(r.total,3)
  assert.equal(r.defense,54)
  assert.equal(r.barracks,true)
  assert.deepEqual((await api(100000)).intel.reports[0].report,r)
  assert.equal((await target(100000)).intel.reports.length,0)
  assert.equal(result.cities.find(c=>!c.mine).stock,undefined)
})
test('Skill controls report contents and detection warnings are private and delayed',async t=>{
  const api=setup()
  t.mock.method(Math,'random',()=>0.1)
  await api(100,order('barracks'))
  await api(145,order('infantry'))
  await api(160,order('dragoons'))
  await api(190,order('rangers'))
  await api(10000,order('scouts'))
  const net=createTravel(atlas)
  const kinds=['infantry','dragoons','rangers','scouts']
  const durations=kinds.map(k=>spyPlan(net,'Centre','Erie',k).seconds)
  assert(durations[0]>durations[1]&&durations[1]>durations[3])
  for(const spy of kinds)await api(11000,{...send,spy})
  const notices=async now=>(await api(now,null,200,'other')).intel.alerts
  assert.equal((await notices(11004)).length,0)
  assert.equal((await notices(11050)).length,3)
  const {reports,alerts}= (await api(11100)).intel
  assert.equal(alerts.length,0)
  for(const {skill,report} of reports){
    assert.equal(!!report.troops,skill>=4)
    assert.equal(!!report.stock,skill>=8)
    assert.equal(!!report.levels,skill===10)
  }
})
