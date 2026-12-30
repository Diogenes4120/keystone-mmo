import assert from 'node:assert/strict'
import {test} from 'node:test'
import {atlas} from '../shared/map.mjs'
import {createTravel} from '../shared/routes.mjs'
import {transportApi} from '../db/transport.mjs'
import {database} from './sqlite.mjs'

const net=createTravel(atlas)
test('All county pairs, speed bonuses and coast restrictions',()=>{
  assert.equal(atlas.provinces.filter(p=>net.isCoastal(p.name)).length,29)
  for(const {name:a} of atlas.provinces)for(const {name:b} of atlas.provinces){
    if(a===b)continue
    const land=net.route(a,b,'wagon'), sea=net.route(a,b,'caravel')
    assert.equal(land.speed,net.isCoastal(a)?2:2.2)
    assert.equal(!!sea,net.isCoastal(a)&&net.isCoastal(b))
    if(sea)assert.equal(sea.speed,5.5)
    for(const r of [land,sea].filter(Boolean))assert.equal(r.seconds,Math.ceil(r.length/r.speed))
  }
})
function setup(){
  const db=database()
  const add=db.prepare("INSERT INTO cities (county,player,name,slot,founded) VALUES(?,?,?,?,?)")
  add.bind('Centre','a','Central',1,null).run()
  add.bind('Erie','a','Port',1,100).run()
  add.bind('Crawford','b','Bay',1,100).run()
  add.bind('Crawford','a','Mine',2,100).run()
  return async (player,now,order,status=200)=>{
    const request=new Request('https://example.test/api/transport',order?{
      method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({id:crypto.randomUUID(),...order})}:{})
    const r=await transportApi(request,db,player,now)
    const data=await r.json()
    assert.equal(r.status,status,data.error)
    return data
  }
}
const city=(data,name)=>data.cities.find(c=>c.mine&&c.county===name)
const order={origin:'Erie',destination:'Crawford',recipient:1,good:'Iron',amount:7,vehicle:'caravel'}
test('Debit on departure, credit exactly once on arrival, vehicle and stock constraints',async()=>{
  const api=setup()
  const data=await api('a',100,order,201)
  assert.equal(city(data,'Erie').stock.Iron,3)
  const eta=100+net.route('Erie','Crawford','caravel').seconds
  assert.equal(data.trips[0].arrival,eta)
  await api('a',101,{...order,amount:1},409)
  await api('a',101,{...order,vehicle:'wagon'},409)
  await api('a',102,{...order,vehicle:'wagon',amount:3},201)
  assert.equal(city(await api('a',103),'Erie').stock.Iron,0)
  assert.equal(city(await api('b',eta-1),'Crawford').stock.Iron,10)
  for(let i=0;i<2;i++) assert.equal(city(await api('b',eta),'Crawford').stock.Iron,17)
  assert.equal(city(await api('a',eta),'Crawford').stock.Iron,10)
  await api('a',eta,{...order,good:'Wool'},409)
  await api('a',100+2*(eta-100),{...order,good:'Wool'},201)
})
test('Owner, capacity, inland ports, forged timing, duplicate requests, production and old city migration',async()=>{
  const api=setup()
  await api(null,100,order,401)
  await api('b',100,order,409)
  await api('a',100,{...order,origin:'Centre'},400)
  await api('a',100,{...order,destination:'Centre'},400)
  await api('a',100,{...order,recipient:3},409)
  await api('a',100,{...order,amount:101},400)
  await api('a',100,{...order,vehicle:'wagon',amount:26},400)
  await api('a',100,{...order,amount:-1},400)
  assert.equal(city(await api('a',100),'Centre').stock.Lumber,10)
  const data=await api('a',3700)
  assert.equal(city(data,'Centre').stock.Lumber,26)
  assert.equal(city(data,'Centre').stock.Iron,18)
  const shipment={...order,origin:'Centre',vehicle:'wagon',id:crypto.randomUUID(),arrival:0}
  const sent=await api('a',3700,shipment,201)
  assert(sent.trips[0].arrival>3700)
  await api('a',7300,shipment,409)
})
