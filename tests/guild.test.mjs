import test from 'node:test'
import assert from 'node:assert/strict'
import {database} from './sqlite.mjs'
import {transportApi} from '../db/transport.mjs'
import {citiesApi} from '../db/cities.mjs'
import {atlas} from '../shared/map.mjs'
import {createTravel} from '../shared/routes.mjs'
import {countyLayout} from '../shared/holdings.mjs'

const t=46000
const mine=r=>r.cities.find(c=>c.mine)
const call=(body)=>({method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({id:crypto.randomUUID(),county:'Centre',...body})})
async function setup(){
  const db=database()
  const city=db.prepare('INSERT INTO cities(county,player,slot,name,founded) VALUES(?,?,?,?,?)')
  const api=async(player,body,status=body?201:200,now=t)=>{
    const request=new Request('https://example.test/api/transport'+(body==='desk'?'?desk=Centre':body==='ranks'?'?rankings=1':''),body&&typeof body==='object'?call(body):{})
    const response=await transportApi(request,db,player,now,!body?.spy)
    const data=await response.json()
    assert.equal(response.status,status,JSON.stringify([player,body,data.error]))
    return data
  }
  for(const [i,user] of ['a','b','c'].entries()){
    city.bind('Centre',user,i+1,'Fort '+user,100).run()
    await api(user,{military:'barracks',quantity:1},201,100)
    await api(user,{military:'infantry',quantity:5},201,t-2000)
    await api(user,{military:'cannons',quantity:6},201,t-1500)
  }
  const guild=(await api('a',{guild:'create',name:'The Union'})).guild
  assert.equal(guild.members,1)
  await api('b',{guild:'join',code:'invalid'},409)
  const joined=await api('b',{guild:'join',code:guild.code.toLowerCase()})
  assert.equal(joined.guild.members,2)
  assert.equal(joined.cities[0].ally,1)
  assert.ok(!JSON.stringify(await api('c')).includes(guild.code))
  return api
}
const order={guild:'defend',kind:'infantry',quantity:5,destination:'Centre',target:2}
const shot={castle:'siege',escort:'infantry',kind:'cannons',quantity:2,destination:'Centre',target:2}
test('Allied detachments occupy slots, fight under walls, and cannot be spent twice',async()=>{
  const api=await setup()
  const guard={garrison:'station',kind:'infantry',quantity:5}
  assert.equal(mine(await api('b',guard)).castle.defense,90)
  await api('a',shot,409)
  await api('c',order,409)
  await api('a',{...order,kind:'cannons'},409)
  const dispatched=await api('a',order)
  const {id,arrives}=dispatched.guild.orders[0]
  assert.ok(arrives>t)
  assert.equal(mine(dispatched).castle.away,5)
  assert.equal(mine(dispatched).castle.defense,0)
  const inbound=mine(await api('b'))
  assert.equal(inbound.castle.incoming,5)
  assert.equal(inbound.castle.free,15)
  assert.equal(inbound.castle.occupied,5)
  assert.equal(inbound.castle.defense,90)
  await api('a',guard,409)
  await api('a',order,409)
  await api('a',{spy:'infantry',origin:'Centre',destination:'Centre',target:3},409)
  await api('a',{guild:'leave'},409)
  await api('b',{guild:'leave'},409)
  const defended=mine(await api('b',null,200,arrives))
  assert.equal(defended.castle.defense,180)
  assert.equal(defended.castle.occupied,10)
  assert.equal(defended.troops.infantry,0)
  const hit=await api('c',shot,201,arrives)
  assert.equal(hit.battle.defense,undefined)
  assert.equal((await api('c','desk',200,hit.battle.returned)).battles.length,0)
  const report=(await api('b','desk',200,hit.battle.returned)).battles[0]
  assert.equal(report.defense,180)
  assert.equal(report.damage,16)
  const survivors=mine(await api('c',null,200,hit.battle.returned))
  assert.equal(survivors.troops.cannons,4)
  assert.equal(survivors.troops.infantry,3)
  await api('c',{guild:'recall',id},409,arrives)
  const home=await api('b',{guild:'recall',id},201,arrives)
  assert.equal(mine(home).castle.defense,90)
  const returnTime=home.guild.orders[0].homeAt
  assert.equal(mine(await api('a',null,200,returnTime-1)).troops.infantry,0)
  assert.equal(mine(await api('a',null,200,returnTime)).troops.infantry,5)
  const again=await api('a',order,201,returnTime)
  const done=again.guild.orders[0].homeAt
  assert.equal(mine(await api('a',null,200,done)).troops.infantry,5)
  assert.equal(mine(await api('b',null,200,done)).castle.guests,0)
  await api('a',{guild:'leave'},201,done)
})
test('Cannons reverse roles. Both guns and escorts are committed for the entire trip',async()=>{
  const api=await setup()
  const guns={garrison:'station',kind:'cannons',quantity:6}
  const held=mine(await api('a',guns))
  assert.equal(held.castle.defense,192)
  assert.equal(held.castle.base,96)
  assert.equal(held.troops.cannons,0)
  const raid={...shot,target:3}
  await api('a',raid,409)
  await api('a',{...guns,garrison:'withdraw'},201)
  await api('a',{...raid,escort:null},409)
  await api('a',{...raid,escort:'cannons'},409)
  await api('a',{...raid,quantity:6},409)
  const hit=await api('a',raid)
  const report=(await api('a','desk',200,hit.battle.returned)).battles[0]
  assert.equal(report.attack,42)
  assert.equal(report.damage,58)
  assert.equal(mine(hit).troops.infantry,3)
  assert.equal(mine(hit).castle.away,4)
  assert.equal(mine(hit).castle.defense,0)
  await api('a',guns,409)
  await api('a',{...guns,kind:'infantry',quantity:4},409)
  const back=mine(await api('a',null,200,hit.battle.returned))
  assert.equal(back.troops.cannons,6)
  assert.equal(back.troops.infantry,5)
  assert.equal(back.castle.occupied,0)
})
test('Allied cannons and their escort defend after arrival, never on the road',async()=>{
  const api=await setup()
  const force={...order,kind:'cannons',quantity:2,escort:'infantry'}
  const {arrives,expires,homeAt}=(await api('a',force)).guild.orders[0]
  assert.equal(mine(await api('b',null,200,arrives-1)).castle.defense,0)
  const wall=mine(await api('b',null,200,arrives)).castle
  assert.equal(wall.defense,100)
  assert.equal(wall.occupied,4)
  await api('b',{garrison:'withdraw',kind:'cannons',quantity:1},409,arrives)
  assert.equal(mine(await api('b',null,200,expires)).castle.defense,0)
  assert.equal(mine(await api('a',null,200,expires)).castle.away,4)
  assert.equal(mine(await api('a',null,200,homeAt)).castle.away,0)
})
test('A guild rally is one joint battle with a single launch, return and report for both contributors',async()=>{
  const api=await setup()
  const join={...order,kind:'cannons',quantity:4,escort:'infantry',guild:'rally',target:3}
  await api('a',{...join,escort:null},409)
  const first=await api('a',join)
  const rally=first.guild.orders[0].id
  const partner=await api('b',{...join,rally})
  assert.equal(partner.guild.orders.length,2)
  assert.equal(mine(partner).troops.cannons,2)
  const launch={castle:'siege',destination:'Centre',target:3,rally}
  await api('b',launch,409)
  const hit=await api('a',launch)
  assert.equal((await api('a','desk',200)).battles.length,0)
  assert.equal((await api('a','desk',200)).movements[0].homeAt,hit.battle.returned)
  assert.equal(mine(hit).troops.cannons,2)
  assert.equal(mine(await api('c')).castle.hp,100)
  assert.equal(mine(await api('c',null,200,hit.battle.arrives)).castle.hp,0)
  const scores=(await api('a','ranks',200,hit.battle.returned)).entries
  assert.deepEqual(scores.map(p=>p.battles).sort(),[0,1,1])
  assert.ok(scores.every(p=>p.army===11))
  await api('a',launch,409)
  await api('b',{guild:'recall',id:partner.guild.orders[1].id},409)
  for(const p of ['a','b']){
    const desk=await api(p,'desk',200,hit.battle.returned)
    assert.equal(desk.battles[0].attack,168)
    assert.equal(desk.battles[0].damage,100)
    assert.equal(desk.battles.length,1)
    assert.equal(desk.battles[0].outgoing,1)
    assert.equal(mine(await api(p,null,200,hit.battle.returned)).troops.cannons,6)
  }
})
test('Cancel, withdrawal and rally expiry release the right detachments',async()=>{
  const api=await setup()
  const join={...order,guild:'rally',target:3}
  const rally=(await api('a',join)).guild.orders[0].id
  const id=(await api('b',{...join,rally})).guild.orders[1].id
  await api('b',{guild:'recall',id})
  assert.equal(mine(await api('a')).troops.infantry,0)
  await api('b',{...join,rally})
  await api('a',{guild:'recall',id:rally})
  assert.equal(mine(await api('b')).troops.infantry,5)
  await api('a',join)
  assert.equal(mine(await api('a',null,200,t+1800)).troops.infantry,5)
})
test('All 67 county layouts are stable, distinct, with 5 real slots and reciprocal named roads',async()=>{
  const net=createTravel(atlas),unique=new Set()
  for(const p of atlas.provinces){
    const layout=countyLayout(atlas,net,p)
    assert.deepEqual(layout,countyLayout(atlas,net,p))
    assert.deepEqual(layout.sites.map(a=>a.slot).sort(),[1,2,3,4,5])
    const reached=new Set([layout.sites[0]])
    for(const [a,b] of layout.branches){
      assert.ok(reached.has(a))
      reached.add(b)
    }
    assert.deepEqual(reached,new Set([...layout.sites,...layout.estates]))
    unique.add(JSON.stringify(layout.sites))
    assert.ok(layout.roads.length)
    for(const road of layout.roads)assert.ok(net.neighbors(road.name).includes(p.name))
  }
  assert.equal(unique.size,67)
  const db=database()
  const claim=(player,slot)=>citiesApi(new Request('https://example.test/api/cities',call({slot,name:'Oak'})),db,player)
  assert.equal((await (await claim('a',5)).json()).cities[0].slot,5)
  assert.equal((await claim('b',5)).status,409)
  assert.equal((await claim('b',6)).status,400)
  assert.equal((await claim('b',1)).status,201)
})
