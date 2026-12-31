import test from 'node:test'
import assert from 'node:assert/strict'
import {database} from './sqlite.mjs'
import {transportApi} from '../db/transport.mjs'
import {balancesFor} from '../db/storage.mjs'
import {dayRange} from '../db/desk.mjs'
import {troopTypes,unitUpkeep} from '../shared/buildings.mjs'

const [start]=dayRange('2026-12-30')
function setup(){
  const db=database()
  const found=db.prepare('INSERT INTO cities(county,player,slot,name,founded) VALUES(?,?,?,?,?)')
  found.bind('Centre','me',1,'Home',start-3600).run()
  found.bind('Centre','them',2,'Rival',start-3600).run()
  const seed=(kind,count)=>db.prepare("INSERT INTO military_orders (id,county,slot,kind,quantity,started,seconds,finish,first_material,first_amount,second_material,second_amount) VALUES(?,'Centre',1,?,?,?,1,?,'Iron',0,'Grain',0)")
    .bind(crypto.randomUUID(),kind,count,start-1000,start-1000+count).run()
  const api=async (t,body,status=body?201:200)=>{
    const req=new Request('https://test.example/'+(body==='desk'?'?desk=Centre':''),body&&typeof body==='object'?{
      method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({id:crypto.randomUUID(),county:'Centre',...body})
    }:{})
    const res=await transportApi(req,db,'me',start+t,!body?.spy)
    const data=await res.json()
    assert.equal(res.status,status,JSON.stringify([body,data.error]))
    if(data.cities)assert.equal(data.cities.find(c=>!c.mine).upkeep,undefined)
    return data.cities?.find(c=>c.mine)??data
  }
  const inspect=async t=>(await balancesFor(db,'me','Centre',start+t))[0]
  return {db,seed,api,inspect}
}
test('Upkeep starts on individual completion. Cannons have the highest attack, defense in fort and cost',async()=>{
  const {api,inspect}=setup()
  const troops=Object.entries(troopTypes).filter(([kind])=>kind!=='cannons')
  for(const [kind,u] of troops){
    assert.deepEqual(unitUpkeep(kind,10),{Fish:1,Grain:1})
    assert.ok(u.attack<troopTypes.cannons.attack&&u.defense<troopTypes.cannons.fortDefense)
    assert.ok(u.cost.reduce((n,c)=>n+c.amount,0)<26)
  }
  await api(0,{military:'barracks',quantity:1})
  const before=await api(45)
  const queued=await api(45,{military:'cannons',quantity:1,cost:0,upkeep:0})
  assert.equal(queued.stock.Iron,before.stock.Iron-16)
  assert.equal(queued.stock.Lumber,before.stock.Lumber-10)
  assert.equal(queued.stock.Coal,before.stock.Coal-8)
  assert.equal((await api(104)).upkeep.Iron,0)
  const ready=await api(105)
  assert.equal(ready.upkeep.Iron,1)
  assert.equal(ready.upkeep.Lumber,1)
  assert.equal(ready.upkeep.Coal,0)
  assert.equal(ready.upkeep.Grain,0)
  await api(105,{military:'infantry',quantity:2})
  assert.equal((await api(120)).upkeep.Fish,0.1)
  assert.equal((await api(135)).upkeep.Grain,0.2)
  const later=await inspect(3705)
  assert.equal(later.spent.Iron,1)
  assert.ok(Math.abs(later.spent.Fish-(3585+3570)*0.1/3600)<1e-10)
})
test('No retroactive charges. Home, garrison and away troops share one bill, including escorts',async()=>{
  const {seed,api,inspect}=setup()
  seed('infantry',10)
  seed('cannons',4)
  const before=await api(0)
  assert.equal(before.stock.Iron,20)
  assert.equal(before.stock.Lumber,25)
  await api(0,{garrison:'station',kind:'infantry',quantity:5})
  const deployed=await api(0,{castle:'siege',kind:'cannons',quantity:2,escort:'infantry',destination:'Centre',target:2})
  assert.equal(deployed.castle.away,4)
  assert.deepEqual(deployed.upkeep,before.upkeep)
  const after=await api(3600)
  for(const [g,net] of Object.entries({Fish:8,Grain:8,Iron:4,Lumber:12})){
    assert.equal(after.stock[g]-before.stock[g],net)
  }
  assert.deepEqual((await api(3600)).stock,after.stock)
  assert.equal((await inspect(-1)).upkeep.Fish,0)
  const desk=await api(3600,'desk',200)
  assert.equal(desk.output.Fish,9)
  assert.equal(desk.upkeep.Fish,1)
  assert.equal(desk.upkeep.Iron,4)
})
test('Full bins sustain units. Shortages block new field orders until resupply, without debt',async()=>{
  const {seed,api,db,inspect}=setup()
  seed('cannons',12)
  seed('infantry',1)
  await api(0)
  await api(0,{garrison:'station',kind:'cannons',quantity:1})
  const empty=await api(20*3600)
  assert.equal(empty.castle.defense,24)
  assert.equal(empty.stock.Iron,0)
  assert.equal(empty.stock.Lumber,121)
  assert.equal((await inspect(20*3600)).spent.Iron,194)
  const action={castle:'siege',destination:'Centre',target:2,kind:'cannons',quantity:1,escort:'infantry'}
  assert.match((await api(20*3600,action,409)).error,/Iron/)
  await api(20*3600,{...action,guild:'rally'},409)
  await api(20*3600,{...action,kind:'infantry'})
  const arrival=start+21*3600
  db.prepare("INSERT INTO shipments(id,origin,sender,destination,recipient,vehicle,good,amount,departure,arrival) VALUES('test','Centre',2,'Centre',1,'wagon','Iron',8,?,?)").bind(arrival-60,arrival).run()
  assert.equal((await api(21*3600-1)).stock.Iron,0)
  assert.equal((await api(21*3600)).stock.Iron,8)
  assert.equal((await api(21*3600)).castle.defense,32)
  await api(21*3600,action)
  assert.equal((await api(22*3600)).stock.Iron,4)
  const full=await inspect(100*3600)
  assert.equal(full.stock.Lumber,250)
  assert.equal(full.spent.Lumber,1200)
  assert.equal(full.output.Lumber,1440)
})
test('Food shortages stop scouts and cannon escorts and weaken local soldiers until resupplied',async()=>{
  const {api,seed,db}=setup()
  seed('scouts',100)
  seed('infantry',50)
  seed('cannons',1)
  await api(0,{garrison:'station',kind:'infantry',quantity:5})
  const city=await api(36000)
  assert.equal(city.stock.Grain,0)
  assert.equal(city.castle.defense,67)
  assert.deepEqual(city.castle.shortages,['Fish','Grain'])
  const target={destination:'Centre',target:2}
  const issue=await api(36000,{...target,spy:'scouts',origin:'Centre'},409)
  assert.match(issue.error,/Fish and Grain/)
  await api(36000,{...target,castle:'siege',kind:'cannons',escort:'infantry',quantity:1},409)
  for(const g of ['Fish','Grain'])db.prepare("INSERT INTO shipments(id,origin,sender,destination,recipient,vehicle,good,amount,departure,arrival) VALUES(?,'Centre',2,'Centre',1,'wagon',?,8,?,?)").bind(g,g,start+36000,start+36060).run()
  assert.equal((await api(36059)).castle.defense,67)
  assert.equal((await api(36060)).castle.defense,90)
})

test('A rally that runs out of supplies while assembling must resupply before launch',async()=>{
  const {api,seed,db}=setup()
  seed('cannons',12)
  seed('infantry',1)
  await api(0)
  await api(20400,{guild:'create',name:'Valley'})
  const rally=crypto.randomUUID(),target={destination:'Centre',target:2}
  await api(20400,{id:rally,guild:'rally',kind:'cannons',quantity:1,escort:'infantry',...target})
  const order={castle:'siege',rally,...target}
  assert.match((await api(21600,order,409)).error,/supplies/)
  db.prepare("INSERT INTO shipments(id,origin,sender,destination,recipient,vehicle,good,amount,departure,arrival) VALUES('relief','Centre',2,'Centre',1,'wagon','Iron',8,?,?)").bind(start+21600,start+21660).run()
  await api(21660,order)
})
