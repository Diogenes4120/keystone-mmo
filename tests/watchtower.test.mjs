import test from 'node:test'
import assert from 'node:assert/strict'
import {database} from './sqlite.mjs'
import {transportApi} from '../db/transport.mjs'
import {warningSeconds,watchCost} from '../shared/buildings.mjs'

const t=45000
const mine=r=>r.cities.find(c=>c.mine)
const attack=(quantity=12)=>({castle:'siege',kind:'cavalry',quantity,destination:'Centre',target:2,good:'Iron'})
const station=(quantity=4)=>({garrison:'station',kind:'infantry',quantity})
function world(){
  const db=database()
  const muster=(slot,k,n)=>db.prepare("INSERT INTO military_orders (id,county,slot,kind,quantity,started,seconds,finish,first_material,first_amount,second_material,second_amount) VALUES(?,'Centre',?,?,?,100,1,?,'Iron',0,'Grain',0)").bind(crypto.randomUUID(),slot,k,n,100+n).run()
  for(const [i,p] of ['a','b','c','d'].entries()){
    db.prepare("INSERT INTO cities(county,player,slot,name,founded) VALUES('Centre',?,?,?,100)").bind(p,i+1,'Fort '+p).run()
  }
  muster(1,'cavalry',40)
  muster(2,'infantry',10)
  muster(3,'infantry',10)
  const api=async(player,time,body,status=typeof body==='object'?201:200)=>{
    const req=new Request('https://test.local/'+(body==='desk'?'?desk=Centre':body==='rank'?'?rankings=1':''),typeof body==='object'?{
      method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({id:crypto.randomUUID(),county:'Centre',...body})
    }:{})
    const res=await transportApi(req,db,player,time,true)
    const r=await res.json()
    assert.equal(res.status,status,r.error)
    return r
  }
  return {db,api,muster}
}
test('Warnings have a server-side detection window. No enemy payload or third-party leak',async()=>{
  const {api}=world()
  const {battle}=await api('a',t,attack())
  assert.equal(battle.arrives,t+65)
  assert.equal(battle.returned,t+70)
  assert.equal(mine(await api('b',t+35)).incoming.length,0)
  const [w]=mine(await api('b',t+36)).incoming
  assert.equal(w.arrival,battle.arrives)
  assert.equal(w.fromName,'Fort a')
  assert.equal(w.size,undefined)
  assert.equal(w.attack,undefined)
  assert.equal(w.kinds,undefined)
  assert.equal(w.force,undefined)
  assert.equal((await api('b',t+36,'desk')).incoming[0].arrival,battle.arrives)
  assert.ok(!(await api('d',t+60)).cities.some(c=>c.incoming?.length))
  assert.equal(mine(await api('b',t+65)).incoming.length,0)
})
test('Watchtower upgrades cost materials and gold, finish on the clock and stack with a home scout',async()=>{
  const {api,muster}=world()
  muster(2,'scouts',1)
  const before=mine(await api('b',t))
  const upgrade={good:'Watchtower',level:1}
  assert.equal(before.watchtower,1)
  const building=mine(await api('b',t,upgrade))
  assert.equal(building.treasury.balance,before.treasury.balance-2)
  assert.equal(building.stock.Lumber,before.stock.Lumber-7)
  assert.equal(building.pending.Watchtower,t+30)
  await api('b',t+1,upgrade,409)
  assert.equal(mine(await api('b',t+29)).watchtower,1)
  assert.equal(mine(await api('b',t+30)).watchtower,2)
  let time=t+30
  for(let level=2;level<=4;level++)time=mine(await api('b',time,{...upgrade,level})).pending.Watchtower
  await api('b',time,{...station(1),kind:'scouts'})
  await api('a',time,attack(17))
  const c=mine(await api('b',time))
  assert.equal(c.watchtower,5)
  assert.deepEqual(c.incoming[0].counts,[17])
  assert.equal(c.incoming[0].attack,170)
  assert.equal(warningSeconds(50),270)
  assert.deepEqual(watchCost(50),[])
  await api('b',time,{...upgrade,level:50},400)
})
test('Last-second defense changes wall damage and only survivors bring back goods. Repeated reads never duplicate losses',async()=>{
  const {api}=world()
  const {battle}=await api('a',t,attack(14))
  await api('b',battle.arrives-1,station(2))
  assert.equal(mine(await api('b',battle.arrives-1)).castle.hp,100)
  const target=mine(await api('b',battle.arrives))
  assert.equal(target.castle.hp,0)
  assert.equal(target.castle.occupied,0)
  assert.equal(target.troops.infantry,8)
  assert.equal((await api('a',battle.returned-1,'desk')).battles.length,0)
  for(let i=0;i<2;i++){
    const [r]=(await api('a',battle.returned,'desk')).battles
    assert.equal(r.defense,36)
    assert.equal(r.outcome.attackLost,2)
    assert.equal(r.outcome.defenseLost,2)
    assert.equal(r.amount,48)
    assert.equal(mine(await api('a',battle.returned)).troops.cavalry,38)
    assert.equal((await api('a',battle.returned,'rank')).entries.find(c=>c.mine).army,38)
  }
})
test('Guild alerts and reinforcement cutoff use actual impact, including offline resolution',async()=>{
  for(const offset of [-1,0,1]){
    const {api}=world()
    const {guild}=await api('b',t,{guild:'create',name:'Dawn'})
    await api('c',t,{guild:'join',code:guild.code})
    const {battle}=await api('a',t,attack())
    const ally=(await api('c',t+40)).cities.find(c=>c.ally)
    assert.equal(ally.incoming.length,1)
    assert.equal(ally.stock,undefined)
    assert.equal(ally.archive,undefined)
    const move=await api('c',battle.arrives-19+offset,{guild:'defend',kind:'infantry',quantity:5,destination:'Centre',target:2})
    assert.equal(move.guild.orders[0].arrives,battle.arrives+offset)
    const [report]=(await api('a',t+300,'desk')).battles
    assert.equal(report.defense,offset>0?0:90)
    assert.equal(report.hp,offset>0?0:70)
    const survivors=offset>0?5:3
    assert.equal(mine(await api('b',t+300)).castle.guests,survivors)
    const recall=await api('c',t+300,{guild:'recall',id:move.guild.orders[0].id})
    const back=mine(await api('c',recall.guild.orders[0].homeAt))
    assert.equal(back.troops.infantry,5+survivors)
    assert.equal(back.castle.away,0)
  }
})
test('Two landings resolve in order, and a repaired wall blocks a follow-up raid',async()=>{
  const {api}=world()
  await api('a',t,attack(6))
  const hit=await api('a',t+2,attack(6))
  const reports=(await api('a',hit.battle.returned,'desk')).battles
  assert.deepEqual(reports.map(r=>r.hp),[0,40])
  const raid=await api('a',t+100,{...attack(2),castle:'loot'})
  await api('b',t+101,{castle:'repair'})
  const latest=(await api('a',raid.battle.returned,'desk')).battles[0]
  assert.equal(latest.amount,0)
  assert.equal(latest.outcome.blocked,true)
  assert.equal(latest.hp,100)
})
test('A wiped attack leaves no report and never awards loot',async()=>{
  const {api}=world()
  const hit=await api('a',t,attack(2))
  await api('b',t+1,station())
  assert.equal((await api('a',hit.battle.returned,'desk')).battles.length,0)
  assert.equal(mine(await api('a',hit.battle.returned)).troops.cavalry,38)
  assert.equal((await api('b',hit.battle.returned,'desk')).battles[0].outcome.attackLost,2)
})
test('Cannon and escort losses respect the one-for-one rule and reduce upkeep only once',async()=>{
  const {api,muster}=world()
  muster(1,'cannons',6)
  muster(1,'infantry',6)
  const guns={...attack(6),kind:'cannons',escort:'infantry'}
  await api('a',t,{...guns,escort:null},409)
  const {battle}=await api('a',t,guns)
  await api('b',battle.arrives-1,station(6))
  const report=(await api('a',battle.returned,'desk')).battles[0]
  assert.equal(report.attack,126)
  assert.equal(report.defense,108)
  assert.equal(report.damage,66)
  assert.equal(report.outcome.attackLost,5)
  assert.deepEqual(report.outcome.losses.attack,{cannons:3,infantry:2})
  const c=mine(await api('a',battle.returned))
  assert.equal(c.troops.cannons,3)
  assert.equal(c.troops.infantry,4)
  assert.equal(c.upkeep.Iron,3)
  assert.equal(c.upkeep.Fish,4.4)
  assert.equal(c.castle.away,0)
})
test('Withdrawal before impact frees the soldiers and removes their defense',async()=>{
  const {api}=world()
  await api('b',t,station(5))
  const {battle}=await api('a',t,attack())
  await api('b',battle.arrives-1,{...station(5),garrison:'withdraw'})
  const c=mine(await api('b',battle.arrives))
  assert.equal(c.castle.hp,0)
  assert.equal(c.troops.infantry,10)
  const report=(await api('a',battle.returned,'desk')).battles[0]
  assert.equal(report.defense,0)
  assert.equal(report.outcome.defenseLost,0)
})
