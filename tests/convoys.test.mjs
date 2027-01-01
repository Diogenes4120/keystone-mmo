import test from 'node:test'
import assert from 'node:assert/strict'
import {database} from './sqlite.mjs'
import {transportApi} from '../db/transport.mjs'
import {safeCapacity,armyCapacity} from '../shared/buildings.mjs'
const own=data=>data.cities.find(c=>c.mine)
function setup(){
  const db=database()
  const sites={a:'Erie',b:'Crawford',c:'Centre',d:'Erie'}
  for(const [player,county] of Object.entries(sites))
    db.prepare('INSERT INTO cities(county,slot,name,player,founded,storage_since) VALUES(?,?,?,?,?,100)').bind(county,player==='d'?2:1,'Fort '+player,player,100).run()
  async function call(player,now,body,status=body&&typeof body==='object'?201:200){
    const req=new Request('https://game.test/'+(body==='desk'?'?desk='+sites[player]:body==='rank'?'?rankings=1':''),body&&typeof body==='object'?{
      method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({county:sites[player],id:crypto.randomUUID(),...body})
    }:{})
    const res=await transportApi(req,db,player,now,!body?.origin)
    const data=await res.json()
    assert.equal(res.status,status,JSON.stringify([player,body,data.error]))
    return data
  }
  return {call,db}
}
const now=32000
const send={origin:'Centre',destination:'Erie',recipient:1,vehicle:'wagon',good:'Fish',amount:25}
const patrol=(shipment,convoy='raid',kind='cavalry',quantity=1)=>({convoy,kind,shipment,quantity})
async function train(call,player,kind='cavalry',quantity=2,at=now){
  await call(player,100,{military:'barracks',quantity:1})
  await call(player,at-1000,{military:kind,quantity})
}
test('Field scouts expose routes. Half a wagon load rounds down, travels home once and cannot be raided twice',async()=>{
  const {call}=setup()
  await train(call,'d')
  const sent=await call('c',now,send)
  const s=own(sent).convoys[0],arrival=s.arrival
  assert.equal(own(await call('b',now)).convoys.length,0)
  await call('b',now,patrol(s.id),409)
  await call('a',now,patrol(s.id),409)
  await call('d',now,patrol(s.id,'escort'),409)
  await call('d',now,patrol(s.id,'raid','frigate'),409)
  const field=own(await call('d',now))
  assert.equal(field.convoys[0].guard,null)
  const sortie=own(await call('d',now,{...patrol(s.id),cargo:99999}))
  assert.equal(sortie.troops.cavalry,1)
  assert.equal(sortie.availableFleet.wagon,0)
  assert.equal(sortie.reserved.Fish,12)
  await call('d',now,patrol(s.id),409)
  await call('d',now,{...send,origin:'Erie',destination:'Centre',amount:1},409)
  const desk=await call('d',now,'desk')
  const home=desk.movements[0].homeAt
  assert.equal(desk.battles.length,0)
  assert.equal((await call('a',arrival-1,'desk')).shipments[0].stolen,0)
  assert.equal((await call('a',arrival,'desk')).shipments[0].stolen,12)
  assert.equal((await call('d',home-1,'desk')).battles.length,0)
  assert.equal((await call('d',home,'desk')).battles[0].amount,12)
  const noRaid=setup()
  await train(noRaid.call,'d')
  const back=own(await call('d',home))
  assert.equal(back.stock.Fish,own(await noRaid.call('d',home)).stock.Fish+12)
  assert.equal(own(await call('a',arrival)).stock.Fish,own(await noRaid.call('a',arrival)).stock.Fish+13)
  assert.equal(back.troops.cavalry,2)
  assert.equal(back.availableFleet.wagon,1)
  assert.equal((await call('d',home,'rank')).entries.find(r=>r.mine).battles,1)
})
test('Allied escorts can respond before arrival. Overwhelming defense wipes raiders without a report',async()=>{
  const {call}=setup()
  await train(call,'b','dragoons')
  await train(call,'d')
  const {guild}=await call('a',now,{guild:'create',name:'Union'})
  await call('b',now,{guild:'join',code:guild.code})
  const s=own(await call('c',now,send)).convoys[0]
  await call('b',now,patrol(s.id),409)
  await call('d',now,patrol(s.id))
  assert.equal(own(await call('b',now)).convoys[0].engaged,1)
  await call('b',s.arrival-1,patrol(s.id,'escort','dragoons',2),409)
  const guard=own(await call('b',now+1,patrol(s.id,'escort','dragoons',2)))
  assert.equal(guard.troops.dragoons,0)
  assert.equal(guard.convoys[0].guard,28)
  await call('b',now+2,{garrison:'station',kind:'dragoons',quantity:1},409)
  assert.equal((await call('a',s.arrival,'desk')).shipments[0].stolen,0)
  const after=s.homeAt+100
  assert.equal((await call('d',after,'desk')).battles.length,0)
  assert.equal(own(await call('d',after)).troops.cavalry,1)
  assert.equal(own(await call('b',after)).troops.dragoons,2)
  assert.equal((await call('b',after,'desk')).battles[0].defense,28)
  assert.equal((await call('b',after,'rank')).entries.find(r=>r.mine).battles,1)
})
test('Sea market, shore scouts, ship escorts, limited space and full gold payment',async()=>{
  const {call}=setup()
  const at=78000
  await train(call,'d','scouts',1,at)
  await call('d',at-2000,{warship:'frigate'})
  await call('a',at-1800,{warship:'frigate'})
  await call('a',at-200,{good:'Storehouse',level:1})
  const id=crypto.randomUUID()
  await call('b',at,{market:'post',vehicle:'caravel',good:'Lumber',amount:80,price:7,id})
  const s=own(await call('a',at,{market:'accept',id})).convoys[0]
  await call('d',at,patrol(s.id,'raid','scouts'),409)
  await call('a',at,patrol(s.id,'escort','frigate'))
  assert.equal(own(await call('d',at)).convoys[0].guard,40)
  const out=own(await call('d',at,patrol(s.id,'raid','frigate')))
  assert.equal(out.availableFleet.caravel,0)
  assert.equal(out.troops.frigate,0)
  assert.equal((await call('a',s.arrival,'desk')).shipments[0].stolen,40)
  assert.equal((await call('a',s.homeAt,'desk')).battles[0].amount,40)
  assert.equal((await call('b',s.homeAt,'desk')).shipments[0].price,7)
  assert.equal(own(await call('d',s.homeAt)).troops.frigate,1)
})
test('Sieges respect upgraded bins even for unsold goods, reserve returning cargo and stop at army capacity',async()=>{
  const {call}=setup()
  await train(call,'d','cavalry',18)
  await call('a',now-100,{good:'Storehouse',level:1})
  const before=own(await call('a',now))
  const cap=safeCapacity(before.storehouse.capacity)
  assert.equal(cap,29)
  assert.equal(safeCapacity(250),25)
  assert.equal(armyCapacity([{quantity:3,kind:'cannons',escort:'infantry'}]),6)
  await call('a',now,{market:'post',vehicle:'caravel',amount:before.stock.Fish,good:'Fish',price:9})
  const result=await call('d',now,{castle:'siege',kind:'cavalry',quantity:18,destination:'Erie',target:1,good:'Fish'})
  assert.equal(result.offers.length,1)
  const arrival=result.battle.arrives
  const last=own(await call('a',arrival-1))
  const resolved=await call('a',arrival)
  assert.equal(resolved.offers.length,0)
  const after=own(resolved)
  assert.equal(after.stock.Fish,cap)
  assert.ok(Object.values(after.stock).every(n=>n>=cap))
  assert.equal(Object.keys(last.stock).reduce((n,g)=>n+last.stock[g]+last.listed[g]-after.stock[g],0),72)
  assert.equal((await call('d',now,'desk')).battles.length,0)
  const report=(await call('d',result.battle.returned,'desk')).battles[0]
  assert.equal(report.amount,72)
  assert.equal(report.haul.Fish,last.stock.Fish+last.listed.Fish-cap)
})
test('Nearly empty stores stay safe, including on repeat attacks after a breach',async()=>{
  const {call,db}=setup()
  db.prepare('UPDATE cities SET founded=? WHERE player=?').bind(now-60,'a').run()
  await train(call,'d','cavalry',12)
  const before=own(await call('a',now))
  const order={castle:'siege',kind:'cavalry',quantity:10,destination:'Erie',target:1,good:'Iron'}
  const hit=await call('d',now,order)
  await call('d',now,{...order,castle:'loot',quantity:2},409)
  const again=await call('d',hit.battle.returned,{...order,castle:'loot',quantity:2})
  const after=own(await call('a',again.battle.returned))
  assert.equal(after.castle.hp,0)
  assert.deepEqual(after.stock,before.stock)
  assert.ok((await call('d',again.battle.returned,'desk')).battles.every(b=>!b.amount))
})
test('A wagon committed on the market cannot raid. Escort ties repel and spare both armies',async()=>{
  const {call}=setup()
  await train(call,'d','cavalry')
  await train(call,'a','cavalry')
  const id=crypto.randomUUID()
  await call('d',now,{market:'post',id,good:'Iron',amount:1,price:3,vehicle:'wagon'})
  const route=own(await call('c',now,send)).convoys[0]
  await call('d',now,patrol(route.id),409)
  await call('d',now,{market:'cancel',id})
  await call('d',now,patrol(route.id))
  await call('a',now,patrol(route.id,'escort','cavalry',2))
  const returned=await call('d',route.homeAt)
  assert.equal(own(returned).troops.cavalry,2)
  assert.equal(own(returned).availableFleet.wagon,1)
  assert.equal((await call('d',route.homeAt,'desk')).battles[0].amount,0)
  assert.equal(own(await call('a',route.homeAt)).troops.cavalry,2)
})

test('A mixed convoy raid books one cargo load and returns both troop types',async()=>{
  const {call}=setup()
  await train(call,'d')
  await call('d',now-500,{military:'infantry',quantity:2})
  const s=own(await call('c',now,send)).convoys[0]
  const units={infantry:1,cavalry:1},order={convoy:'raid',shipment:s.id,units}
  for(const bad of [{cannons:1},{infantry:3,cavalry:1},{cavalry:0},{}])await call('d',now,{...order,units:bad},409)
  const away=own(await call('d',now,order))
  assert.equal(away.troops.infantry,1)
  assert.equal(away.troops.cavalry,1)
  assert.equal(away.reserved.Fish,12)
  assert.equal(away.availableFleet.wagon,0)
  const [march]=(await call('d',now,'desk')).movements
  assert.deepEqual(march.units,units)
  const [battle]=(await call('d',march.homeAt,'desk')).battles
  assert.deepEqual(battle.units,units)
  assert.equal(battle.amount,12)
  const back=own(await call('d',march.homeAt))
  assert.equal(back.troops.cavalry,2)
  assert.equal(back.troops.infantry,2)
})

test('Mixed cargo travels in one wagon and splits actual stolen goods between the two ledgers',async()=>{
  const {call}=setup(),control=setup()
  for(const api of [call,control.call]){
    await train(api,'d')
    await api('c',now)
    await api('a',now)
  }
  const cargo={Fish:10,Iron:15}
  const shipment={origin:'Centre',destination:'Erie',recipient:1,vehicle:'wagon',cargo}
  const before=own(await call('c',now))
  await call('c',now,{...shipment,cargo:{Fish:10,Iron:16}},400)
  await call('c',now,{...shipment,cargo:{Iron:1,Gold:1}},400)
  const sent=await call('c',now,shipment),s=own(sent).convoys[0]
  assert.equal(sent.trips.length,1)
  for(const [g,n] of Object.entries(cargo))assert.equal(own(sent).stock[g],before.stock[g]-n)
  assert.equal(own(sent).availableFleet.wagon,0)
  const raid=own(await call('d',now,patrol(s.id)))
  assert.equal(raid.reserved.Iron+raid.reserved.Fish,12)
  const home=s.homeAt+999
  const received=own(await call('a',home)),raider=own(await call('d',home))
  const a=own(await control.call('a',home)),d=own(await control.call('d',home))
  for(const [g,n] of Object.entries(cargo)){
    assert.equal(raider.stock[g]-d.stock[g],raid.reserved[g])
    assert.equal(received.stock[g]-a.stock[g],n-raid.reserved[g])
  }
  await call('c',home,'rank')
})
test('Looting one part cancels the entire unsold mixed lot and releases the rest',async()=>{
  const {call}=setup()
  await train(call,'d','cavalry',18)
  const lot={market:'post',vehicle:'caravel',cargo:{Fish:25,Clay:15},price:9,id:crypto.randomUUID()}
  await call('a',now,lot)
  const start=await call('d',now,{castle:'siege',kind:'cavalry',quantity:18,destination:'Erie',target:1,good:'Fish'})
  const end=await call('a',start.battle.arrives)
  assert.equal(end.offers.length,0)
  assert.equal(own(end).listed.Clay,0)
  assert.equal(own(end).availableFleet.caravel,1)
  await call('b',start.battle.arrives,{market:'accept',id:lot.id},409)
})
