import test from 'node:test'
import assert from 'node:assert/strict'
import {database} from './sqlite.mjs'
import {transportApi} from '../db/transport.mjs'
import {freightGoods} from '../shared/routes.mjs'
import {buildingCost,upgradeSeconds,storehouseCost,storageCapacity} from '../shared/buildings.mjs'

function setup(){
  const db=database()
  const add=db.prepare('INSERT INTO cities(county,player,slot,name,founded) VALUES(?,?,?,?,?)')
  add.bind('Centre','owner',1,'Home',100).run()
  add.bind('Centre','neighbor',2,'Other',100).run()
  add.bind('Clinton','owner',1,'Next',100).run()
  add.bind('Erie','owner',1,'Port',100).run()
  const api=async (now,body,status=body?201:200,player='owner',hall=true,county='Centre')=>{
    const request=new Request('https://example.test/api/town-hall',body?{
      method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)
    }:{})
    const result=await transportApi(request,db,player,now,hall)
    const data=await result.json()
    assert.equal(result.status,status,data.error)
    return data.cities?.find(c=>c.mine&&c.county===county)
  }
  return api
}
const saw={county:'Centre',good:'Lumber',level:1}
const dispatch={origin:'Centre',destination:'Clinton',recipient:1,vehicle:'wagon',good:'Iron',amount:5}
test('founding grants eight buildings, only future output improves, previous fractions persist',async()=>{
  const api=setup()
  const first=await api(100)
  assert.deepEqual(Object.values(first.levels),Array(8).fill(1))
  const before=await api(3880)
  const after=await api(3880,saw)
  assert.equal(after.stock.Lumber,before.stock.Lumber)
  assert.equal(after.stock.Iron,before.stock.Iron-6)
  assert.equal(after.stock.Grain,before.stock.Grain-4)
  assert.equal(after.rates.Lumber,16.8)
  assert.equal(after.pending.Lumber,3910)
  assert.equal((await api(3909)).levels.Lumber,1)
  await api(3909,{...saw,level:2},409)
  const done=await api(3910)
  assert.equal(done.rates.Lumber,16.8*1.05)
  assert.deepEqual(done.pending,{})
  assert.equal(after.rates.Iron,8.7)
  assert.equal((await api(7480)).stock.Lumber,45)
  assert.equal((await api(7480,undefined,200,'neighbor')).levels.Lumber,1)
  await api(7480,saw,409,'stranger')
  await api(7480,saw,401,null)
})
test('no replay, skipping levels, double spending or forged prices',async()=>{
  const api=setup()
  await api(100,{...saw,level:2},409)
  await api(100,{...saw,cost:0})
  await api(100,saw,409)
  await api(100,{...saw,level:2},409)
  await api(100,{...dispatch,id:crypto.randomUUID()},409,'owner',false)
  await api(100,{...dispatch,id:crypto.randomUUID(),amount:4},201,'owner',false)
  assert.equal((await api(100)).stock.Iron,0)
  const other=setup()
  await other(100,{...dispatch,id:crypto.randomUUID()},201,'owner',false)
  await other(100,saw,409)
})
test('each building compounds to level 50, costs scale and cap is binding',async()=>{
  const api=setup()
  let t=100+25*3600
  for(let level=1;level<50;level++){
    const before=await api(t)
    assert.equal(before.storehouse.level,level)
    const [a,b]=storehouseCost(level)
    const start=await api(t,{county:'Centre',good:'Storehouse',level})
    assert.equal(start.stock.Lumber,before.stock.Lumber-a.amount)
    assert.equal(start.stock.Stone,before.stock.Stone-b.amount)
    assert.equal(start.storehouse.capacity,storageCapacity(level))
    t+=upgradeSeconds(level)
    assert.equal((await api(t)).storehouse.capacity,Math.round(250*1.15**level))
    t+=a.amount*360
  }
  await api(t,{county:'Centre',good:'Storehouse',level:50},400)
  t+=8000*3600
  // Reserve a population of 420 for the eight fully staffed production buildings.
  for(let level=1;level<7;level++){
    await api(t,{county:'Centre',good:'Town Hall',level})
    t+=upgradeSeconds(level)
  }
  for(const [i,good] of freightGoods.entries()){
    let prev=0
    const initial=(await api(t)).rates[good]
    for(let level=1;level<50;level++){
      const cost=buildingCost(i,level)
      const total=cost.reduce((s,c)=>s+c.amount,0)
      assert(total>prev)
      prev=total
      const before=await api(t)
      const started=await api(t,{county:'Centre',good,level})
      assert.equal(started.levels[good],level)
      assert.equal(started.pending[good]-t,Math.ceil(30*1.15**(level-1)))
      t+=upgradeSeconds(level)
      const next=await api(t)
      assert.equal(next.levels[good],level+1)
      assert.equal(next.rates[good],initial*1.05**level)
      for(const c of cost)assert.equal(before.stock[c.name]-started.stock[c.name],c.amount)
    }
    await api(t,{county:'Centre',good,level:50},400)
  }
  const start=await api(t), top=await api(t+3600)
  assert(Math.abs(top.stock.Iron-start.stock.Iron-8.7*1.05**49)<1)
})
test('Stable orders reserve materials and only finished wagons can carry concurrent loads',async()=>{
  const api=setup(), build={county:'Centre',vehicle:'wagon',id:crypto.randomUUID(),finish:0,cost:0}
  const city=await api(100,build)
  assert.deepEqual(city.fleet,{wagon:1,caravel:0})
  assert.equal(city.pending.wagon,130)
  assert.equal(city.stock.Lumber,4)
  assert.equal(city.stock.Iron,7)
  await api(100,{county:'Centre',good:'Fish',level:1},409)
  const send=(t,status)=>api(t,{...dispatch,id:crypto.randomUUID(),good:'Fish',amount:1},status,'owner',false)
  await send(129,201)
  await send(129,409)
  assert.equal((await send(130,201)).fleet.wagon,2)
  await send(130,409)
  await api(130,{...build,id:crypto.randomUUID()},409)
  await api(4000,build,409)
  await api(4000,{...build,id:crypto.randomUUID()})
  await api(4001,{...build,id:crypto.randomUUID()},409)
  assert.equal((await api(4030)).fleet.wagon,3)
})
test('Only coastal cities can run a Dockyard, independently of their Stable',async()=>{
  const api=setup()
  const ship={county:'Centre',vehicle:'caravel',id:crypto.randomUUID()}
  await api(4000,ship,400)
  await api(4000,{...ship,county:'Erie'},409,'stranger')
  const port=(t,b,status)=>api(t,b,status,'owner',true,'Erie')
  const before=await port(4000)
  const start=await port(4000,{...ship,county:'Erie'})
  assert.equal(start.stock.Lumber,before.stock.Lumber-10)
  assert.equal(start.stock.Wool,before.stock.Wool-6)
  await port(4001,{...ship,county:'Erie',id:crypto.randomUUID()},409)
  await port(4001,{county:'Erie',vehicle:'wagon',id:crypto.randomUUID()})
  assert.deepEqual((await port(4059)).fleet,{wagon:2,caravel:1})
  assert.deepEqual((await port(4060)).fleet,{wagon:2,caravel:2})
})
const armyOrder=(military,quantity=1)=>({military,quantity,county:'Centre',id:crypto.randomUUID()})
test('Barracks is built once, locks training until completion and shares stock with transport and upgrades',async()=>{
  const api=setup()
  await api(100,armyOrder('infantry'),409)
  await api(100,armyOrder('barracks',2),400)
  await api(100,armyOrder('barracks'),409,'outsider')
  const start=await api(100,{...armyOrder('barracks'),seconds:1,cost:0})
  assert.equal(start.stock.Lumber,4)
  assert.equal(start.stock.Stone,4)
  assert.equal(start.pending.barracks,145)
  assert.equal(start.barracks,false)
  await api(144,armyOrder('infantry'),409)
  await api(144,armyOrder('barracks'),409)
  await api(145,{...dispatch,id:crypto.randomUUID(),good:'Stone'},409,'owner',false)
  await api(145,{county:'Centre',good:'Iron',level:1},409)
  await api(145,{county:'Centre',vehicle:'wagon',id:crypto.randomUUID()},409)
  assert.equal((await api(145)).barracks,true)
  await api(5000,armyOrder('barracks'),409)
})
test('Costs paid upfront, individual recruits credited once, no replay or training overlap',async()=>{
  const api=setup()
  await api(100,armyOrder('barracks'))
  const order=armyOrder('infantry',3)
  const first=await api(145,order)
  assert.equal(first.troops.infantry,0)
  assert.equal(first.stock.Iron,7)
  assert.equal(first.stock.Grain,7)
  assert.equal(first.pending.recruit,160)
  assert.equal(first.training.finish,190)
  await api(159,armyOrder('scouts'),409)
  assert.equal((await api(160)).troops.infantry,1)
  assert.equal((await api(189)).troops.infantry,2)
  const done=await api(190)
  assert.equal(done.troops.infantry,3)
  assert.equal(done.training,undefined)
  await api(190,order,409)
  await api(190,armyOrder('cavalry',2),409)
  await api(190,armyOrder('cavalry'))
  assert.equal((await api(300000)).troops.cavalry,1)
  assert.equal((await api(300000)).troops.infantry,3)
  const neighbor=await api(300000,undefined,200,'neighbor')
  assert.equal(neighbor.troops.infantry,0)
  assert.equal(neighbor.barracks,false)
})
test('Every unit type can train, with per-city garrisons and server-validated quantities',async()=>{
  const api=setup()
  await api(100,armyOrder('barracks'))
  for(const value of [0,1.5,101,'2',-1])await api(10000,armyOrder('infantry',value),400)
  await api(10000,armyOrder('constructor'),400)
  let now=10000
  for(const military of ['infantry','cavalry','dragoons','scouts','rangers']){
    const state=await api(now,armyOrder(military,2))
    assert.equal(state.training.kind,military)
    now=state.training.finish
    assert.equal((await api(now)).troops[military],2)
  }
  assert.equal((await api(now,undefined,200,'owner',true,'Clinton')).barracks,false)
})
test('Full stores stop accruing and a larger store only earns new output after completion',async()=>{
  const api=setup()
  const t=100+200*3600
  const full=await api(t)
  assert.equal(full.storehouse.capacity,250)
  assert.deepEqual(Object.values(full.stock),Array(8).fill(250))
  const build={county:'Centre',good:'Storehouse',level:1}
  const start=await api(t,build)
  assert.equal(start.pending.Storehouse,t+30)
  assert.equal(start.stock.Lumber,242)
  assert.equal(start.stock.Stone,244)
  await api(t+29,{...build,level:2},409)
  const expanded=await api(t+30)
  assert.equal(expanded.storehouse.capacity,288)
  assert.equal(expanded.stock.Iron,250)
  assert.equal(expanded.stock.Lumber,242)
  const later=await api(t+3630)
  assert.equal(later.stock.Iron,258)
  assert.equal(later.stock.Lumber,258)
  assert.equal((await api(t+36000)).stock.Iron,288)
})
test('In-flight loads reserve room. A full destination cannot consume cargo or tie up the vehicle',async()=>{
  const api=setup()
  const t=100+239*360
  const send=(origin,amount,status)=>api(t,{...dispatch,id:crypto.randomUUID(),origin,amount},status,'owner',false)
  await send('Centre',2,409)
  assert.equal((await api(t)).stock.Iron,249)
  await send('Centre',1,201)
  const port=now=>api(now,undefined,200,'owner',true,'Clinton')
  assert.equal((await port(t)).reserved.Iron,1)
  assert.equal((await port(t)).stock.Iron,249)
  await send('Erie',1,409)
  assert.equal((await port(t+3600)).reserved.Iron,0)
  assert.equal((await port(t+3600)).stock.Iron,250)
})
test('A migrated city keeps surplus supplies, and concurrent spending uses a fresh ledger',async()=>{
  const db=database()
  const t=100+60*3600
  db.prepare('INSERT INTO cities(county,player,slot,name,founded,storage_since) VALUES(?,?,?,?,?,?)')
    .bind('Centre','owner',1,'Home',100,t).run()
  const {balancesFor}=await import('../db/storage.mjs')
  const {upgradeAction}=await import('../db/production.mjs')
  const {atlas}=await import('../shared/map.mjs')
  const province=atlas.provinces.find(p=>p.name==='Centre')
  const [before]=await balancesFor(db,'owner','Centre',t)
  assert.equal(before.stock.Iron,610)
  const first=upgradeAction(db,'owner',province,'Lumber',1,t,before)
  const stale=upgradeAction(db,'owner',province,'Stone',1,t,before)
  assert.equal(first.run().meta.changes,1)
  assert.equal(stale.run().meta.changes,0)
  const [later]=await balancesFor(db,'owner','Centre',t+3600)
  assert.equal(later.stock.Iron,604)
  assert.equal(later.stock.Lumber,910)
})
