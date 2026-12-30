import test from 'node:test'
import assert from 'node:assert/strict'
import {atlas} from '../shared/map.mjs'
import {createTravel,hourlyRates,regionalStandings,freightGoods} from '../shared/routes.mjs'
import {countyLayout} from '../shared/holdings.mjs'
import {database} from './sqlite.mjs'
import {transportApi} from '../db/transport.mjs'
import {balancesFor} from '../db/storage.mjs'

test('67 stable profiles, each with a 50% specialty, one Count and five independent player slots',()=>{
  const net=createTravel(atlas),profiles=new Set(),leaders=regionalStandings(atlas)
  const kings=[]
  for(const p of atlas.provinces){
    const rates=hourlyRates(p)
    assert.deepEqual(rates,hourlyRates({...p}))
    profiles.add(JSON.stringify(rates))
    assert.equal(rates.length,8)
    assert.equal(Math.max(...rates),rates[p.region])
    for(const [i,rate] of rates.entries()){
      const factor=rate/(i===p.region?1.5:1)
      assert.ok(factor>=8.5&&factor<=11.5)
      assert.ok(Math.abs(factor*10-Math.round(factor*10))<1e-8)
    }
    const {estates,sites,branches,standing}=countyLayout(atlas,net,p)
    assert.equal(sites.length,5)
    assert.equal(estates.filter(e=>e.role==='Count').length,1)
    assert.deepEqual(standing,leaders.get(p.name))
    for(const e of estates){
      assert.ok(branches.some(([a,b])=>a===e||b===e))
      if(e.role==='King')kings.push(p)
    }
    const all=[...sites,...estates]
    for(const a of all)for(const b of all)if(a!==b)assert.ok(Math.abs(a.x-b.x)>23||Math.abs(a.y-b.y)>23,p.name)
  }
  assert.equal(profiles.size,67)
  assert.equal(kings.length,3)
  assert.deepEqual(kings.map(p=>p.region).sort(),[0,1,2])
  for(const seat of kings){
    assert.equal(leaders.get(seat.name).rank,1)
    for(const p of atlas.provinces.filter(p=>p.region===seat.region)){
      assert.equal(leaders.get(p.name).king,seat.name)
      assert.ok(leaders.get(seat.name).total>=leaders.get(p.name).total)
    }
  }
})

test('Existing cities retain old earnings and upgrades, then use local yields for stock and economy',async()=>{
  const db=database()
  db.prepare("INSERT INTO cities(county,player,slot,name,founded) VALUES('Centre','mayor',1,'Pine',100)").bind().run()
  db.prepare("INSERT INTO upgrades(county,slot,good,level,built,increment,first_material,first_amount,second_material,second_amount,started) VALUES('Centre',1,'Iron',2,3700,0.5,'Stone',6,'Coal',4,3670)").bind().run()
  const get=async (t,q='')=>(await transportApi(new Request('https://test.example/'+q),db,'mayor',t)).json()
  const first=(await get(10900)).cities[0]
  assert.equal(first.stock.Iron,41)
  assert.equal(first.rates.Iron,8.7*1.05)
  assert.equal((await get(14500)).cities[0].stock.Iron,50)
  const [earlier]=await balancesFor(db,'mayor','Centre',7300)
  assert.equal(earlier.stock.Iron,30)
  assert.equal(earlier.rates.Iron,10.5)
  assert.equal((await get(14500,'?rankings=1')).entries[0].economy,82.44)
})
