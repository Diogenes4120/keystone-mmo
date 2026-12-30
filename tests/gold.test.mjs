import test from 'node:test'
import assert from 'node:assert/strict'
import {database} from './sqlite.mjs'
import {transportApi} from '../db/transport.mjs'
import {goldRate,goldFee,upgradeSeconds,hallCost} from '../shared/buildings.mjs'
import {dayRange} from '../db/desk.mjs'

const [start,end]=dayRange('2026-12-30')
function setup(){
  const db=database()
  const insert=db.prepare('INSERT INTO cities(county,slot,name,player,founded) VALUES(?,?,?,?,?)')
  insert.bind('Centre',1,'Capital','me',start).run()
  insert.bind('Centre',2,'Other','rival',start).run()
  insert.bind('Erie',1,'Port','me',start).run()
  const api=async (now,body,status=body?201:200,query='')=>{
    const req=new Request('https://test.example/'+query,body?{method:'POST',headers:{'content-type':'application/json'},
      body:JSON.stringify({county:'Centre',good:'Town Hall',level:1,...body})}:{})
    const res=await transportApi(req,db,'me',now,true)
    const data=await res.json()
    assert.equal(res.status,status,JSON.stringify([data.error,body]))
    if(!data.cities)return data
    assert.equal(data.cities.find(c=>!c.mine).treasury,undefined)
    assert.equal(data.cities.find(c=>c.county==='Erie').treasury.level,1)
    return data.cities.find(c=>c.county==='Centre'&&c.mine)
  }
  return {db,api,desk:(now,day='')=>api(now,null,200,'?desk=Centre&day='+day)}
}
test('Each city produces gold offline, changes rate on completion, and keeps earning past storage limits',async()=>{
  const {api,desk}=setup()
  const first=await api(start)
  assert.deepEqual(first.treasury,{balance:10,rate:10,level:1})
  const order=await api(start,{goldCost:0,rate:999,finish:start})
  assert.equal(order.treasury.balance,8)
  assert.equal(order.pending['Town Hall'],start+30)
  assert.equal(order.stock.Lumber,4)
  assert.equal(order.stock.Stone,2)
  await api(start,{},409)
  await api(start,{level:2},409)
  assert.equal((await api(start+29)).treasury.rate,10)
  assert.equal((await api(start+30)).treasury.rate,10.5)
  assert.deepEqual((await desk(start+7200)).gold,{earned:20,spent:2,balance:28})
  const full=await api(start+100*3600)
  assert.equal(full.stock.Lumber,full.storehouse.capacity)
  assert.equal(full.treasury.balance,1057)
  assert.deepEqual((await api(start+100*3600)).treasury,full.treasury)
})
test('Existing construction stays paid, income starts at rollout and midnight charges belong to the correct date',async()=>{
  const {db,api,desk}=setup()
  db.prepare('UPDATE cities SET gold_since=? WHERE county=?').bind(end-3600,'Centre').run()
  db.prepare("INSERT INTO upgrades(county,slot,good,level,built,increment,first_material,first_amount,second_material,second_amount,started) VALUES('Centre',1,'Iron',2,?,0.5,'Stone',6,'Coal',4,?)").bind(start+30,start).run()
  assert.equal((await api(end-3600)).treasury.balance,10)
  assert.equal((await api(end,{good:'Fish'})).treasury.balance,18)
  assert.deepEqual((await desk(end+2,'2026-12-30')).gold,{earned:10,spent:0,balance:20})
  assert.deepEqual((await desk(end+2)).gold,{earned:0,spent:2,balance:18})
})
test('Sufficient materials alone cannot buy upgrades without treasury funds',async()=>{
  const {db,api}=setup()
  db.prepare('UPDATE cities SET gold_since=? WHERE county=?').bind(end,'Centre').run()
  for(const good of ['Iron','Lumber','Fish','Clay','Coal'])await api(end,{good})
  const empty=await api(end)
  assert.equal(empty.treasury.balance,0)
  assert.ok(empty.stock.Stone>=8&&empty.stock.Lumber>=6)
  await api(end,{goldCost:-5000},409)
  await api(end+720,{})
})
test('Town Hall upgrade fees, materials, duration and compounding are enforced through level 50',async()=>{
  const {api}=setup()
  let now=start
  for(let level=1;level<50;level++){
    now+=2000*3600
    await api(now,{level,good:'Storehouse'})
    now+=upgradeSeconds(level)+2000*3600
    const before=await api(now)
    const queued=await api(now,{level})
    assert.equal(queued.treasury.balance,before.treasury.balance-goldFee(level))
    assert.equal(queued.pending['Town Hall'],now+upgradeSeconds(level))
    for(const item of hallCost(level))assert.equal(queued.stock[item.name],before.stock[item.name]-item.amount)
    now+=upgradeSeconds(level)
    assert.equal((await api(now)).treasury.rate,goldRate(level+1))
  }
  await api(now,{level:50},400)
})
