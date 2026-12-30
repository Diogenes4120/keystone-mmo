import test from 'node:test'
import assert from 'node:assert/strict'
import {database} from './sqlite.mjs'
import {transportApi} from '../db/transport.mjs'
import {garrisonLimit,wallStrength} from '../shared/buildings.mjs'

const mine=data=>data.cities.find(c=>c.mine)
const order=(military,quantity=1)=>({military,quantity})
const upgrade={good:'Star Castle',level:1}
const attack=(quantity,castle='siege')=>({castle,quantity,kind:'cavalry',destination:'Centre',target:2,good:'Fish'})
function setup(){
  const db=database()
  const city=db.prepare('INSERT INTO cities(county,player,slot,name,founded) VALUES(?,?,?,?,?)')
  city.bind('Centre','a',1,'Fort A',100).run()
  city.bind('Centre','b',2,'Fort B',100).run()
  return async function call(player,time,action,status=action?201:200){
    const req=new Request('https://example.test/api/transport'+(action==='reports'?'?desk=Centre':action==='ranks'?'?rankings=1':''),action&&typeof action==='object'?{
      method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({id:crypto.randomUUID(),county:'Centre',...action})
    }:{})
    const res=await transportApi(req,db,player,time,!action?.spy)
    const data=await res.json()
    assert.equal(res.status,status,data.error)
    return data
  }
}
const t=50000
test('Only manually stationed units use slots. New recruits and returning spies stay in the field',async()=>{
  const api=setup()
  const first=mine(await api('a',100,order('barracks')))
  assert.deepEqual([first.castle.hp,first.castle.capacity],[100,25])
  const queued=mine(await api('a',t,order('infantry',26)))
  assert.equal(queued.castle.free,25)
  assert.equal(queued.castle.defense,0)
  const post={garrison:'station',kind:'infantry',quantity:25,id:crypto.randomUUID()}
  await api('a',t+1,post,409)
  const next=t+390
  const ready=mine(await api('a',next))
  assert.equal(ready.castle.defense,0)
  assert.equal(ready.troops.infantry,26)
  await api('a',next,{...post,quantity:26},409)
  const guard=mine(await api('a',next,post))
  assert.equal(guard.castle.defense,450)
  assert.equal(guard.castle.occupied,25)
  const spy={spy:'infantry',origin:'Centre',destination:'Centre',target:2}
  const away=mine(await api('a',next,spy))
  assert.equal(away.castle.defense,450)
  assert.equal(away.castle.away,1)
  assert.equal(away.troops.infantry,0)
  await api('a',next,spy,409)
  await api('a',next,order('scouts'))
  await api('a',next,upgrade)
  const withdraw={garrison:'withdraw',kind:'infantry',quantity:2}
  assert.equal(mine(await api('a',next,withdraw)).castle.defense,414)
  await api('a',next,{...withdraw,quantity:24},409)
  await api('a',next,{...post,quantity:1},409)
  assert.equal(mine(await api('a',next+29)).castle.capacity,25)
  const larger=mine(await api('a',next+30))
  assert.equal(larger.castle.capacity,50)
  assert.equal(larger.castle.hp,150)
  assert.equal(larger.castle.free,27)
  assert.equal(larger.troops.scouts,1)
  assert.equal(mine(await api('a',next+50)).troops.infantry,3)
  assert.equal(garrisonLimit(50),1250)
  assert.equal(wallStrength(50),2550)
})
test('Automatic breach loot, follow-up guarded loot, round trip, repairs and both Mayor reports',async()=>{
  const api=setup()
  await api('a',100,order('barracks'))
  await api('b',100,order('barracks'))
  await api('a',t-900,order('cavalry',16))
  await api('b',t-900,order('infantry',2))
  await api('b',t,{garrison:'station',kind:'infantry',quantity:2})
  await api('a',t,attack(14,'loot'),409)
  await api('a',t,{...attack(14),target:1},409)
  const repel=await api('a',t,attack(3))
  assert.deepEqual(Object.keys(repel.battle).sort(),['action','arrives','departed','returned'])
  await api('a',t,attack(14),409)
  assert.equal(mine(await api('b',repel.battle.arrives-1)).castle.hp,100)
  const start=repel.battle.returned
  const shot=await api('a',start,attack(7))
  assert.equal(shot.battle.hp,undefined)
  await api('a',start,attack(9,'loot'),409)
  const breach=await api('a',shot.battle.returned,{...attack(11),amount:55,hp:99})
  assert.equal(breach.battle.hp,undefined)
  assert.equal(breach.battle.amount,undefined)
  const before=mine(await api('b',breach.battle.arrives-1))
  const broken=mine(await api('b',breach.battle.arrives))
  assert.equal(broken.stock.Fish,before.stock.Fish-44)
  assert.equal(broken.castle.defense,0)
  assert.equal(broken.breached,1)
  await api('b',breach.battle.arrives,upgrade,409)
  const raid={...attack(3,'loot'),id:crypto.randomUUID()}
  const capture=await api('a',breach.battle.returned,raid)
  assert.equal(capture.battle.amount,undefined)
  assert.equal(mine(capture).reserved.Fish,0)
  await api('a',breach.battle.returned,raid,409)
  const previous=mine(await api('b',capture.battle.arrives-1))
  const restored=mine(await api('b',capture.battle.arrives,{castle:'repair'}))
  assert.equal(restored.stock.Fish,previous.stock.Fish-12)
  assert.equal(restored.stock.Stone,previous.stock.Stone-5)
  assert.equal(restored.castle.hp,100)
  assert.equal(restored.castle.defense,0)
  assert.equal(restored.breached,0)
  await api('a',capture.battle.arrives,attack(1,'loot'),409)
  const returned=mine(await api('a',capture.battle.returned))
  assert.equal(returned.reserved.Fish,0)
  assert.ok(returned.stock.Fish>=mine(capture).stock.Fish+12)
  assert.equal(returned.troops.cavalry,13)
  const scores=(await api('a',capture.battle.returned,'ranks',200)).entries
  assert.equal(scores.find(e=>e.mine).battles,2)
  assert.equal(scores.find(e=>!e.mine).battles,1)
  for(const who of ['a','b']){
    const reports=(await api(who,capture.battle.returned,'reports',200)).battles
    assert.equal(reports.length,4)
    assert.equal(reports[3].defense,36)
    assert.equal(reports[3].damage,0)
    assert.equal(reports[2].hp,48)
    assert.equal(reports[1].hp,0)
    assert.deepEqual(reports[1].haul,{Fish:44})
    assert.equal(reports[0].outgoing,Number(who==='a'))
    assert.equal(reports[0].amount,12)
  }
})
test('Walls completed during the approach absorb the attack at arrival',async()=>{
  const api=setup()
  await api('a',100,order('barracks'))
  await api('a',t-900,order('cavalry',10))
  await api('b',t,upgrade)
  const {battle}=await api('a',t+5,attack(10))
  await api('a',t+5,{spy:'cavalry',origin:'Centre',destination:'Centre',target:2},409)
  const c=mine(await api('b',t+30)).castle
  assert.deepEqual([c.level,c.hp,c.maxHp,c.multiplier],[2,150,150,2])
  assert.equal(mine(await api('b',battle.arrives)).castle.hp,50)
  assert.equal(mine(await api('b',battle.arrives+1,{castle:'repair'})).castle.hp,150)
})
