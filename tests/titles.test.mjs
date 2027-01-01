import test from 'node:test'
import assert from 'node:assert/strict'
import {database} from './sqlite.mjs'
import {transportApi} from '../db/transport.mjs'
import {createTravel,localPair} from '../shared/routes.mjs'
import {atlas} from '../shared/map.mjs'
import {fight} from '../db/battles.mjs'
import {countyBalance,spyPlan,neutralFort,siegePower,garrisonDefense} from '../shared/buildings.mjs'

const start=2700000,count='Centre · Count',king='Elk · King'
const own=(data,key='Centre')=>data.cities.find(c=>c.mine&&c.county===key)
const challenge={castle:'siege',destination:count,target:1,quantity:70,kind:'cavalry'}
const coronation={...challenge,destination:king,quantity:260}
function setup(db=database()){
  for(const [i,p] of ['a','b','c','d'].entries()){
    db.prepare("INSERT INTO cities(county,player,slot,name,founded) VALUES('Centre',?,?,?,100)").bind(p,i+1,'Fort '+p).run()
    for(const [kind,n] of [['cavalry',100],['cavalry',100],['cavalry',100],['cavalry',40],['cannons',4],['scouts',1]]){
      db.prepare("INSERT INTO military_orders (id,county,slot,kind,quantity,started,seconds,finish,first_material,first_amount,second_material,second_amount) VALUES(?,'Centre',?,?,?,100,1,?,'Iron',0,'Grain',0)")
        .bind(crypto.randomUUID(),i+1,kind,n,100+n).run()
    }
  }
  return async (p,now,body,status=typeof body==='object'?201:200)=>{
    const req=new Request('https://test.example/'+(typeof body==='string'?'?desk='+encodeURIComponent(body):''),typeof body==='object'?{
      method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({id:crypto.randomUUID(),county:'Centre',...body})
    }:{})
    const res=await transportApi(req,db,p,now,!body?.spy&&!body?.vehicle)
    const data=await res.json()
    assert.equal(res.status,status,JSON.stringify([body,data.error]))
    return data
  }
}
test('Only attacking the actual Count estate awards it. Ownership and bonuses pass on return',async()=>{
  const api=setup()
  await api('a',start,{...challenge,target:2},409)
  for(const prize of ['Elk · Count','Centre · King','Beaver · King'])await api('a',start,{...challenge,prize},409)
  const hit=await api('a',start,challenge)
  const end=hit.battle.returned
  assert.equal(own(hit).bonus,0)
  assert.equal(hit.cities.find(c=>c.slot===2).breached,0)
  await api('c',start,challenge,409)
  const waiting=await api('a',end-1,'Centre')
  assert.equal(waiting.battles.length,0)
  assert.equal(waiting.movements[0].homeAt,end)
  assert.equal(waiting.movements[0].destination,count)
  assert.equal(waiting.movements[0].prize,undefined)
  assert.equal((await api('a',end,'Centre')).battles[0].prize,count)
  const won=await api('a',end)
  const notices=won.community.world.filter(e=>e.kind==='title')
  assert.equal(notices.length,1)
  assert.deepEqual([notices[0].from,notices[0].role,notices[0].county,notices[0].sent],['Centre/1','Count','Centre',end])
  assert.equal(own(won,count).ruler,'Fort a')
  assert.equal(own(won,count).castle.hp,100)
  assert.equal(own(won,count).stock.Fish,10)
  assert.equal(own(won).bonus,.025)
  assert.equal(own(won).upkeep.Iron,2)
  assert.equal(own(won).upkeep.Lumber,2)
  assert.equal(own(won).upkeep.Grain,31.5)
  assert.ok((await api('a',end+3600,count)).output.Fish>0)
  await api('a',end+3600,{county:count,military:'barracks',quantity:1})
  await api('a',end+5000,{county:count,military:'infantry',quantity:1})
  await api('a',end+5500,{county:count,garrison:'station',kind:'infantry',quantity:1})
  await api('b',end+5500,{...challenge,destination:'Centre',target:4,prize:count},409)
  await api('a',end+5500,challenge,409)
  const second=await api('c',end+5500,challenge)
  const next=second.battle.returned
  const lost=await api('a',next)
  assert.equal(own(lost).bonus,0)
  assert.equal(own(lost).upkeep.Iron,4)
  assert.equal(own(lost,count),undefined)
  await api('a',next,count,403)
  assert.equal((await api('a',next,'Centre')).battles[0].outgoing,0)
  const winner=await api('c',next)
  const global=(await api('b',next)).community.world
  assert.deepEqual(global.filter(i=>i.kind==='title').map(i=>i.from),['Centre/1','Centre/3'])
  assert.equal(global.filter(i=>i.kind==='welcome').length,4)
  assert.deepEqual(global,winner.community.world)
  assert.equal(own(winner).bonus,.025)
  assert.equal(own(winner,count).castle.hp,100)
  assert.equal(own(winner,count).castle.stationed.infantry,0) // the guard died defending the estate
  assert.ok(own(winner,count).barracks)
  assert.equal((await api('c',next+100)).cities.length,5)
})
test('King supersedes Count, removes only cannon upkeep, speeds wagon and scout travel, and leaves sea speed alone',async()=>{
  const api=setup(),net=createTravel(atlas)
  const t=(await api('a',start,challenge)).battle.returned
  const march=(await api('a',t,coronation)).battle
  const end=march.returned
  assert.equal(march.arrives-t,60+spyPlan(net,'Centre',king,'cavalry',.025).seconds)
  assert.equal((await api('a',t,'Centre')).movements[0].destination,king)
  assert.equal((await api('d',end-1)).community.world.some(i=>i.role==='King'),false)
  const won=await api('a',end)
  const throne=(await api('c',end+1)).community.world.filter(i=>i.role==='King')
  assert.equal(throne.length,1)
  assert.deepEqual([throne[0].region,throne[0].county,throne[0].sent,throne[0].from],['Central','Elk',end,'Centre/1'])
  assert.equal(won.cities.filter(c=>c.mine).length,2)
  assert(!won.cities.some(c=>c.county===count))
  assert.equal(won.community.people.length,4)
  assert.match((await api('a',end+1,challenge,409)).error,/reigning King/)
  await api('a',end+1,count,403)
  for(const name of [king,'Centre'])assert.equal(own(won,name).bonus,.05)
  assert.equal(own(won).upkeep.Iron,0)
  assert.equal(own(won).upkeep.Lumber,0)
  assert.equal(own(won).upkeep.Fish,21.1)
  const send={origin:'Centre',destination:king,recipient:1,vehicle:'wagon',good:'Fish',amount:1}
  const {trips:[trip]}=await api('a',end,send)
  const duration=net.route('Centre',king,'wagon',.05).seconds
  assert.equal(trip.arrival,end+duration)
  assert.equal(trip.homeAt,end+2*duration)
  assert.equal((await api('a',trip.arrival,'Centre')).movements[0].homeAt,trip.homeAt)
  await api('a',trip.homeAt-1,send,409)
  await api('a',trip.homeAt,send)
  const {intel}=await api('a',trip.homeAt,{origin:'Centre',destination:king,target:1,spy:'cavalry'})
  assert.equal(intel.active[0].observed-trip.homeAt,spyPlan(net,'Centre',king,'cavalry',.05).seconds)
  assert.equal(net.route('Erie','Crawford','caravel',.05).seconds,net.route('Erie','Crawford','caravel').seconds)
  const takeover=await api('d',trip.homeAt+200,coronation)
  const lost=await api('a',takeover.battle.returned)
  assert.equal(own(lost).bonus,0)
  assert.equal(own(lost).upkeep.Iron,4)
  assert.equal(lost.cities.filter(c=>c.mine).length,1)
  const reclaim=await api('a',takeover.battle.returned,challenge)
  assert.equal(own(await api('a',reclaim.battle.returned)).bonus,.025)
})
test('A detected spy lost to scouts leaves no report or remaining mission. Surviving spies report only on return',async t=>{
  const api=setup()
  t.mock.method(Math,'random',()=>0)
  await api('b',start,{garrison:'station',kind:'scouts',quantity:1})
  const spy={spy:'cavalry',origin:'Centre',destination:'Centre',target:2}
  const {intel}=await api('a',start,spy)
  const end=intel.active[0].returned
  assert.equal(intel.active[0].wiped,undefined)
  assert.equal((await api('a',end-1,'Centre')).movements[0].type,'spy')
  const after=await api('a',end)
  assert.equal(own(after).troops.cavalry,339)
  assert.equal(after.intel.reports.length,0)
  assert.equal((await api('a',end,'Centre')).reports.length,0)
  assert.equal((await api('a',end,'Centre')).movements.length,0)
  const next=(await api('a',end,{...spy,target:3})).intel.active[0].returned
  assert.equal((await api('a',next-1,'Centre')).reports.length,0)
  assert.equal((await api('a',next,'Centre')).reports.length,1)
})
test('An estate changing hands recalls allied guards, cancels open rallies and keeps prior combat reports private',async()=>{
  const api=setup()
  const t=(await api('a',start,challenge)).battle.returned
  const {guild}=await api('a',t,{guild:'create',name:'Mountain'})
  await api('d',t,{guild:'join',code:guild.code})
  const order={kind:'cavalry',quantity:1,destination:count,target:1}
  await api('d',t,{...order,guild:'defend'})
  await api('d',t,{...order,guild:'rally'},409)
  const assembly=await api('d',t,{...order,guild:'rally',destination:'Centre',target:3})
  assert.ok(assembly.guild.orders.find(o=>o.rally))
  const opponents=await api('c',t,{guild:'create',name:'Valley'})
  await api('b',t,{guild:'join',code:opponents.guild.code})
  await api('b',t,{...order,guild:'rally'})
  const second=await api('c',t+30,challenge)
  const end=second.battle.returned
  const gained=await api('c',end)
  assert.equal(own(gained,count).castle.guests,0)
  assert.equal(own(await api('b',end)).troops.cavalry,340)
  assert.equal((await api('c',end,count)).battles.length,0)
  assert.ok(!(await api('d',end,'Centre')).movements.some(m=>m.type==='defend'))
  assert.equal(own(await api('d',end+10)).troops.cavalry,338) // one lost defending, one still committed to a rally
  assert.equal(own(await api('d',end+10)).castle.away,1)
})
test('An ordinary city can be breached without ever awarding a title, even if its owner holds that title',async()=>{
  const api=setup()
  const raid={...challenge,destination:'Centre',target:2}
  for(const prize of [count,king])await api('a',start,{...raid,prize},409)
  const end=(await api('a',start,raid)).battle.returned
  assert.equal((await api('a',end,'Centre')).battles[0].prize,null)
  assert.equal(own(await api('a',end)).bonus,0)
  const held=(await api('c',end,challenge)).battle.returned
  const other=(await api('a',held,{...raid,target:3})).battle.returned
  const ruler=await api('c',other)
  assert.equal(own(ruler).castle.hp,0)
  assert.equal(own(ruler,count).castle.hp,100)
  assert.equal(own(ruler).bonus,.025)
  assert.equal(own(await api('a',other)).bonus,0)
})
test('Neutral casualties and wall damage persist and do not become player losses',async()=>{
  const api=setup()
  const hit=(await api('a',start,{...challenge,quantity:56})).battle
  const report=(await api('a',hit.returned,'Centre')).battles[0]
  assert.equal(report.toName,count)
  assert.equal(report.outgoing,1)
  assert.equal(report.hp,60)
  assert.equal(report.defense,520)
  assert.equal(report.outcome.defenseLost,9)
  assert.deepEqual(report.outcome.losses.defense,{infantry:7,cannons:2})
  assert.equal(report.prize,null)
  assert.equal(own(await api('a',hit.returned),count),undefined)
  const finish=(await api('b',hit.returned,{...challenge,quantity:41})).battle.returned
  const second=(await api('b',finish,'Centre')).battles[0]
  assert.equal(second.defense,330)
  const estate=own(await api('b',finish),count)
  assert.equal(estate.castle.hp,100)
  assert.equal(estate.castle.occupied,0)
  assert.equal(estate.civic.military,0)
  assert.equal(estate.upkeep.Fish,0)
  assert.equal((await api('b',finish,count)).battles.length,0)
  assert.equal(own(await api('a',finish)).castle.hp,100)
})

test('Only the main city qualifies a claimant, even when marching from a local second city',async()=>{
  const db=database(),api=setup(db)
  db.prepare("INSERT INTO cities(county,player,slot,name,founded) VALUES('Tioga','a',1,'Home',50)").bind().run()
  const away=await api('a',start,{...challenge,home:'Centre',mainCity:'Centre'},409)
  assert.match(away.error,/Centre County/)
  const regional=await api('a',start,{...challenge,destination:king,region:1},409)
  assert.match(regional.error,/Central region/)
  assert.equal(own(await api('a',start)).troops.cavalry,340)
  const west=await api('a',start,{...coronation,destination:'Pike · King'})
  assert.ok(own(await api('a',west.battle.returned),'Pike · King'))
  await api('a',west.battle.returned,{...challenge,destination:'Pike · Count'},409)
  const blocked=await api('b',west.battle.returned,{...challenge,destination:'Elk · Count'},409)
  assert.match(blocked.error,/Elk County/)
})

test('Only an eligible leader can rally for a title, but allies from elsewhere can join',async()=>{
  const db=database(),api=setup(db)
  db.prepare("INSERT INTO cities(county,player,slot,name,founded) VALUES('Tioga','b',1,'Home',50)").bind().run()
  const t=(await api('a',start,challenge)).battle.returned
  const {guild}=await api('b',t,{guild:'create',name:'Valley'})
  await api('c',t,{guild:'join',code:guild.code})
  const order={guild:'rally',kind:'cavalry',quantity:10,destination:count,target:1}
  assert.match((await api('b',t,order,409)).error,/Centre County/)
  const id=crypto.randomUUID()
  await api('c',t,{...order,id})
  await api('b',t,{...order,rally:id})
  const launch={castle:'siege',rally:id,destination:count,target:1}
  await api('b',t,launch,409)
  const siege=await api('c',t,launch)
  assert.ok(own(await api('c',siege.battle.returned),count))
  assert.equal(own(await api('b',siege.battle.returned),count),undefined)
})

test('An ineligible pending claim cannot transfer a seat or lock out a local challenger',async()=>{
  const db=database(),api=setup(db)
  const {battle}=await api('a',start,challenge)
  await api('a',battle.returned-1)
  db.prepare("INSERT INTO cities(county,player,slot,name,founded) VALUES('York','a',1,'Home',50)").bind().run()
  const returned=await api('a',battle.returned)
  assert.equal(own(returned,count),undefined)
  assert.equal(returned.community.world.some(e=>e.kind==='title'),false)
  const next=await api('b',battle.returned,challenge)
  assert.ok(own(await api('b',next.battle.returned),count))
})

test('A crown vacates the Count estate for a local rival and recalls its allies',async()=>{
  const db=database(),api=setup(db)
  const t=(await api('a',start,challenge)).battle.returned
  const {guild}=await api('a',t,{guild:'create',name:'Merchants'})
  await api('d',t,{guild:'join',code:guild.code})
  await api('d',t,{guild:'defend',kind:'cavalry',quantity:1,destination:count,target:1})
  await api('a',t,{county:count,military:'barracks',quantity:1})
  const {battle}=await api('a',t+60,coronation)
  assert(own(await api('a',battle.returned-1),count))
  const won=await api('a',battle.returned)
  assert.equal(won.cities.some(c=>c.county===count),false)
  assert.equal(won.cities.filter(c=>c.mine).length,2)
  assert.equal(own(await api('d',battle.returned+100)).castle.away,0)
  const rankings=await transportApi(new Request('https://test.example/?rankings=1'),db,'a',battle.returned+100)
  const {entries}=await rankings.json()
  assert.equal(entries.length,4)
  assert.equal(entries.find(p=>p.mine).sites.length,2)
  const next=await api('b',battle.returned+101,challenge)
  const ruler=await api('b',next.battle.returned)
  assert(own(ruler,count).barracks)
  assert.equal(own(ruler).bonus,.025)
  const blocked=await api('a',next.battle.returned,{guild:'rally',kind:'cavalry',quantity:1,destination:count,target:1},409)
  assert.match(blocked.error,/reigning King/)
})

test('Overlapping challenges cannot award both seats, even when both return offline',async()=>{
  for(const offset of [-1,0,1]){
    const db=database(),api=setup(db)
    const a=await api('a',start,coronation)
    const end=a.battle.returned
    const b=await api('a',start,challenge)
    assert(b.battle.returned<end)
    db.prepare('UPDATE castle_events SET returned=? WHERE destination=?').bind(end+offset,count).run()
    const won=await api('a',end+10)
    assert.equal(won.cities.filter(c=>c.mine).length,2)
    assert(own(won,king))
    assert.equal(own(won).bonus,.05)
    assert.equal(won.community.world.filter(e=>e.role==='Count').length,offset<0?1:0)
    const local=await api('b',end+11,challenge)
    assert(own(await api('b',local.battle.returned),count))
  }
})

test('Title challenges require 24 hours and crowns also require a 30-day world',async()=>{
  const db=database(),api=setup(db)
  for(const order of [challenge,coronation]){
    assert.match((await api('a',86499,order,409)).error,/24 hours/)
  }
  db.prepare("UPDATE cities SET founded=? WHERE player='d'").bind(100000-30*86400).run()
  const opens=100000
  assert.equal((await api('a',86500)).royalOpens,opens)
  assert.match((await api('a',opens-1,coronation,409)).error,/30 days/)
  const {battle}=await api('a',opens,coronation)
  assert.ok(own(await api('a',battle.returned),king))
  const t=battle.returned
  db.prepare("UPDATE cities SET founded=? WHERE player='b'").bind(t-86399).run()
  await api('b',t,{guild:'create',name:'Challengers'})
  const order={guild:'rally',kind:'cavalry',quantity:10,destination:king,target:1}
  assert.match((await api('b',t,order,409)).error,/24 hours/)
  await api('b',t+1,order)
})

test('Fresh neutral seats require a substantial force and a King withstands a Count-sized army',()=>{
  const run=(role,quantity)=>fight({action:'siege',destination:'Elk · '+role,target:1,
    force:JSON.stringify([{kind:'cavalry',quantity}])},null,neutralFort(role))
  for(const [role,n] of [['Count',63],['King',250]]){
    assert.equal(run(role,n-1).prize,null)
    assert.equal(run(role,n).prize,'Elk · '+role)
  }
  assert.ok(run('King',70).wiped)
})

test('Artillery needs a 20% advantage to breach, and shortages affect only local units',()=>{
  const attack=quantity=>siegePower([{kind:'cannons',escort:'cavalry',quantity}],450,100)
  assert.equal(attack(20).damage,99)
  assert.equal(attack(21).damage,100)
  assert.equal(garrisonDefense({infantry:10,cannons:2},true,['Iron'],{infantry:5,cannons:2}).defense,228)
})

test('Rangers get hometown defense only in their own garrison, before walls and shortages',()=>{
  const guard=(home,allies,walls=false,shortages=[])=>garrisonDefense(
    {rangers:home+allies},walls,shortages,{rangers:home}).defense
  assert.equal(guard(1,0),8)
  assert.equal(guard(0,1),4)
  assert.equal(guard(10,5,true),200)
  assert.equal(guard(10,5,true,['Fish']),160)
  assert.equal(guard(1,0.5),10)
})

test('County production combines only my local Count seat, after independent upkeep and storage limits',()=>{
  const holding=(county,rate,upkeep,stock,mine=1)=>({county,mine,rates:{Fish:rate},upkeep:{Fish:upkeep},stock:{Fish:stock},reserved:{Fish:0},storehouse:{capacity:250}})
  const city=holding('Tioga',14,16,80),seat=holding('Tioga · Count',12.3,2,30)
  const other=holding('Tioga',999,0,10,0)
  const cities=[other,seat,city]
  assert.deepEqual(localPair(cities,'Tioga'),{city,count:seat})
  assert.deepEqual(localPair(cities,seat.county),{city,count:seat})
  assert.equal(localPair(cities,'Erie'),null)
  assert.equal(localPair([city,{...seat,mine:0}],'Tioga'),null)
  assert.equal(localPair([city,{...seat,county:'Tioga · King'}],'Tioga'),null)
  const rate=()=>countyBalance(city,seat,'Fish')
  assert.equal(rate().rate,8.3)
  seat.reserved.Fish=220
  assert.equal(rate().rate,-2)
  assert.equal(rate().full,false)
  city.upkeep.Fish=0
  assert.equal(rate().rate,14)
  city.stock.Fish=250
  assert.equal(rate().full,true)
  assert.equal(rate().rate,0)
  assert.equal(countyBalance(seat,null,'Fish').rate,0)
})

test('Local mixed loads travel both ways with the correct owner, slot, storage and wagon',async()=>{
  const db=database(),api=setup(db)
  const t=(await api('b',start,challenge)).battle.returned
  const initial=await api('b',t)
  const cargo={Iron:6,Lumber:4}
  const send={origin:'Centre',destination:count,vehicle:'wagon',recipient:1,ownTransfer:true,cargo}
  const back={...send,origin:count,destination:'Centre',recipient:2}
  await api('b',t,{...back,recipient:1},409)
  await api('b',t,{...send,vehicle:'caravel'},400)
  const sent=await api('b',t,send)
  const trip=sent.trips[0]
  assert.equal(trip.sender,2)
  assert.equal(trip.recipient,1)
  assert.equal(own(sent).availableFleet.wagon,0)
  assert.equal(own(sent,count).availableFleet.wagon,1)
  for(const [g,n] of Object.entries(cargo)){
    assert.equal(own(sent).stock[g],own(initial).stock[g]-n)
    assert.equal(own(sent,count).reserved[g],n)
  }
  const arrived=await api('b',trip.arrival)
  for(const [g,n] of Object.entries(cargo))assert.equal(own(arrived,count).stock[g],10+n)
  const reverse=await api('b',trip.arrival,back)
  assert.equal(own(reverse,count).availableFleet.wagon,0)
  assert.equal(own(reverse).reserved.Iron,6)
  const done=await api('b',reverse.trips.find(t=>t.origin===count).homeAt)
  for(const g of Object.keys(cargo)){
    assert.equal(own(done).stock[g],own(initial).stock[g])
    assert.equal(own(done,count).stock[g],10)
    assert.equal(own(done).reserved[g],0)
  }
  assert.equal(own(done,count).availableFleet.wagon,1)
  assert.equal(own(done).availableFleet.wagon,1)
})
