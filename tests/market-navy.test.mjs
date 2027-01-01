import test from 'node:test'
import assert from 'node:assert/strict'
import {database} from './sqlite.mjs'
import {transportApi} from '../db/transport.mjs'
import {warships,shipLimit,berthCost,militaryPrice,troopTypes} from '../shared/buildings.mjs'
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

test('Guns and warships require the displayed coal up front, even for batch orders',async()=>{
  for(const [order,price,coal] of [
    [{military:'cannons',quantity:3},militaryPrice(troopTypes.cannons,3),24],
    [{warship:'frigate'},berthCost('frigate'),40],
    [{warship:'lineShip'},berthCost('lineShip'),90]
  ]){
    assert.equal(price.find(c=>c.name==='Coal').amount,coal)
    const {call,db}=setup()
    await call('a',t-100,{military:'barracks',quantity:1})
    const before=own(await call('a',t))
    // Reserve coal so we're short by one while all other materials are available.
    db.prepare(`INSERT INTO market_offers (id,county,slot,seller,good,amount,price,vehicle,posted)
      VALUES('lot','Erie',1,'a','Coal',?,1,'wagon',?)`).bind(before.stock.Coal-coal+1,t).run()
    await call('a',t,{...order,coal:0,cost:[]},409)
    assert.equal(own(await call('a',t)).stock.Coal,coal-1)
    db.prepare("UPDATE market_offers SET amount=amount-1 WHERE id='lot'").bind().run()
    const built=own(await call('a',t,{...order,coal:0,cost:[]}))
    assert.equal(built.stock.Coal,0)
    for(const {name,amount} of price){
      if(name==='Gold')assert.equal(built.treasury.balance,before.treasury.balance-amount)
      else if(name!=='Coal')assert.equal(built.stock[name],before.stock[name]-amount)
    }
    assert.equal(own(await call('a',t)).stock.Coal,0)
  }
})

test('Old cannon and ship orders retain their original price',async()=>{
  const {call,db}=setup()
  const before=own(await call('a',t))
  db.prepare(`INSERT INTO military_orders (id,county,slot,kind,quantity,started,seconds,finish,first_material,first_amount,second_material,second_amount)
    VALUES('old-gun','Erie',1,'cannons',1,?,60,?,'Iron',16,'Lumber',10)`).bind(t,t+60).run()
  db.prepare(`INSERT INTO naval_orders (id,county,slot,kind,started,finish,gold,iron,lumber)
    VALUES('old-ship','Erie',1,'frigate',?,?,180,80,120)`).bind(t,t+900).run()
  const after=own(await call('a',t))
  assert.equal(after.stock.Coal,before.stock.Coal)
  assert.equal(after.stock.Iron,before.stock.Iron-96)
})

test('One mixed lot reserves combined capacity and changes hands once for one price',async()=>{
  const {call}=setup(),at=15000
  const lot={id:crypto.randomUUID(),market:'post',vehicle:'wagon',cargo:{Iron:14,Fish:11},price:9}
  const initial=own(await call('a',at)),buyer=own(await call('b',at))
  for(const cargo of [{},null,[],{Iron:1,Lumber:25},{Grain:0},{Gold:5},{Iron:1.5},{Iron:-1},{Wool:'1'}])
    await call('a',at,{...lot,cargo},409)
  await call('a',at,{...lot,good:'Fish',amount:1},409)
  const posted=own(await call('a',at,lot))
  assert.equal(posted.listed.Iron,14)
  assert.equal(posted.listed.Fish,11)
  assert.equal(posted.availableFleet.wagon,0)
  const canceled=own(await call('a',at,{market:'cancel',id:lot.id}))
  assert.deepEqual(canceled.stock,initial.stock)
  assert.equal(canceled.availableFleet.wagon,1)
  lot.id=crypto.randomUUID()
  await call('a',at,lot)
  const sent=await call('b',at,accept(lot))
  assert.equal(sent.trips.length,1)
  assert.equal(sent.trips[0].amount,25)
  assert.equal(own(sent).treasury.balance,buyer.treasury.balance-9)
  assert.equal(own(sent).reserved.Fish,11)
  assert.equal(own(sent).reserved.Iron,14)
  assert.equal(own(sent).availableFleet.wagon,0)
  await call('c',at,accept(lot),409)
  const {arrival,homeAt}=sent.trips[0]
  const control=setup()
  await control.call('b',at)
  const normal=own(await control.call('b',arrival))
  const received=own(await call('b',arrival))
  assert.equal(received.stock.Fish,normal.stock.Fish+11)
  assert.equal(received.stock.Iron,normal.stock.Iron+14)
  assert.equal(own(await call('a',arrival)).treasury.balance,own(await control.call('a',arrival)).treasury.balance+9)
  for(const who of ['a','b'])assert.equal(own(await call(who,homeAt)).availableFleet.wagon,1)
  assert.equal((await call('a',homeAt)).community.prices.find(p=>p.good==='Mixed lots').volume,25)
  await call('a',homeAt,'rank')
})
