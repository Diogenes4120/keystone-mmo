import test from 'node:test'
import assert from 'node:assert/strict'
import {database} from './sqlite.mjs'
import {transportApi} from '../db/transport.mjs'
import {warships,shipLimit} from '../shared/buildings.mjs'
const t=210000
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
const offer=(vehicle='wagon',amount=10)=>({market:'post',good:'Iron',vehicle,amount,price:7,id:crypto.randomUUID()})
const accept=({id})=>({market:'accept',id})
const send={origin:'Erie',destination:'Centre',vehicle:'wagon',amount:1,recipient:1,good:'Stone'}
test('Public market locks cargo and fleet, cancel restores both, fresh orders cannot double-spend',async()=>{
  const {call}=setup(),lot=offer(),at=15000
  await call('a',at,offer('wagon',26),409)
  await call('c',at,offer('caravel'),409)
  const before=own(await call('a',at))
  const listing=await call('a',at,lot)
  assert.equal(own(listing).availableFleet.wagon,0)
  assert.equal(own(listing).stock.Iron,before.stock.Iron-10)
  assert.equal((await call('b',at)).offers[0].id,lot.id)
  await call('a',at,offer(),409)
  await call('a',at,send,409)
  await call('a',at,accept(lot),409)
  await call('b',at,{...accept(lot),market:'cancel'},409)
  const back=own(await call('a',at,{...accept(lot),market:'cancel'}))
  assert.equal(back.availableFleet.wagon,1)
  assert.equal(back.stock.Iron,before.stock.Iron)
  await call('b',at,accept(lot),409)
})
test('Both parties need capacity, same-county sales work and only one buyer pays at the posted price',async()=>{
  const {call}=setup(),at=15000,lot=offer(),other=offer()
  const before=own(await call('d',at))
  const seller=own(await call('a',at,lot))
  await call('d',at,other)
  await call('d',at,accept(lot),409)
  await call('d',at,{...accept(other),market:'cancel'})
  const trade=await call('d',at,{...accept(lot),price:1,amount:999})
  assert.equal(trade.offers.length,0)
  const {arrival,homeAt}=trade.trips[0]
  assert.ok(arrival>at&&homeAt>arrival)
  assert.equal(own(trade).treasury.balance,before.treasury.balance-7)
  assert.equal(own(trade).reserved.Iron,10)
  await call('b',at,accept(lot),409)
  await call('a',at,{market:'cancel',id:lot.id},409)
  for(const p of ['a','d']){
    assert.equal(own(await call(p,at)).availableFleet.wagon,0)
    assert.equal(own(await call(p,homeAt)).availableFleet.wagon,1)
    assert.equal((await call(p,at,'desk')).movements[0].homeAt,homeAt)
    assert.equal((await call(p,at,'desk')).shipments[0].price,7)
  }
  assert.equal(own(await call('a',at)).treasury.balance,seller.treasury.balance)
  assert.ok(own(await call('a',arrival)).treasury.balance>=seller.treasury.balance+7)
  assert.ok(own(await call('d',arrival)).stock.Iron>=before.stock.Iron+10)
})
test('Two-caravel lots require two free caravels at each port. Inland, full or underfunded buyers cannot accept',async()=>{
  const {db,call}=setup(),lot=offer('caravel',110),at=48000
  db.prepare("INSERT INTO vehicle_builds(id,county,slot,vehicle,started,finish,first_material,first_amount,second_material,second_amount) VALUES(?,?,1,'caravel',500,560,'Iron',0,'Lumber',0)").bind('one','Erie').run()
  await call('a',at,lot)
  await call('b',at,accept(lot),409)
  await call('c',at,accept(lot),409)
  await call('b',at,{good:'Storehouse',level:1})
  await call('b',at,{vehicle:'caravel'})
  const result=await call('b',at+60,accept(lot))
  assert.equal(own(result).availableFleet.caravel,0)
  assert.equal(own(result).reserved.Iron,110)
  const rich={...offer(),price:999999}
  await call('a',at+60,rich)
  await call('d',at+60,accept(rich),409)
  const full=offer()
  await call('c',t,full)
  await call('a',t,accept(full),409)
})
test('Warships cost gold and supplies, require coastal ports, use separate berths and attack by sea',async()=>{
  const {call}=setup()
  await call('c',t,{warship:'frigate'},409)
  await call('a',110,{warship:'lineShip'},409)
  await call('a',t,{military:'frigate',quantity:1},400)
  const before=own(await call('a',t))
  const build=own(await call('a',t,{warship:'frigate',gold:0}))
  assert.equal(build.treasury.balance,before.treasury.balance-warships.frigate.gold)
  assert.equal(build.stock.Lumber,before.stock.Lumber-warships.frigate.lumber)
  assert.equal(build.troops.frigate,0)
  await call('a',t,{warship:'frigate'},409)
  const time=t+warships.frigate.seconds
  const station={kind:'frigate',quantity:1,garrison:'station'}
  const held=own(await call('a',time,station))
  assert.equal(held.castle.shipCount,1)
  assert.equal(held.castle.shipFree,0)
  assert.equal(held.castle.free,25)
  assert.equal(held.castle.defense,80)
  const shot={castle:'siege',kind:'frigate',quantity:1,destination:'Crawford',target:1}
  await call('a',time,shot,409)
  await call('a',time,{...station,garrison:'withdraw'})
  await call('a',time,{...shot,destination:'Centre'},409)
  const hit=await call('a',time,shot)
  assert.equal(own(hit).troops.frigate,0)
  await call('a',time,station,409)
  assert.equal((await call('a',hit.battle.returned,'desk')).battles[0].damage,62)
  assert.equal(own(await call('a',hit.battle.returned)).troops.frigate,1)
  assert.equal(shipLimit(50),11)
})
test('Allied naval reinforcements reserve berths immediately, defend on arrival and return after recall',async()=>{
  const {call}=setup()
  const {guild}=await call('a',t,{guild:'create',name:'Ocean'})
  await call('b',t,{guild:'join',code:guild.code})
  for(const p of ['a','b'])await call(p,t,{warship:'lineShip'})
  const now=t+1800
  const order={guild:'defend',kind:'lineShip',quantity:1,destination:'Crawford',target:1}
  const [move]=(await call('a',now,order)).guild.orders
  assert.equal(own(await call('b',now)).castle.shipIncoming,1)
  await call('b',now,{garrison:'station',kind:'lineShip',quantity:1},409)
  const fort=own(await call('b',move.arrives)).castle
  assert.equal(fort.defense,190)
  assert.equal(fort.free,25)
  const [leaving]=(await call('a',move.arrives,{guild:'recall',id:move.id})).guild.orders
  assert.equal(own(await call('a',leaving.homeAt)).troops.lineShip,1)
})
