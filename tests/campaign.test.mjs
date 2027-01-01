import test from 'node:test'
import assert from 'node:assert/strict'
import {database} from './sqlite.mjs'
import {transportApi} from '../db/transport.mjs'
import {levyStart} from '../db/reigns.mjs'
import {fieldSupply} from '../shared/buildings.mjs'

const t=levyStart+100000
const own=s=>s.cities.find(c=>c.mine&&!c.role)
function setup(places,cavalry=90){
  const db=database()
  for(const [i,county] of places.entries()){
    const slot=places.slice(0,i).filter(x=>x===county).length+1
    db.prepare('INSERT INTO cities(county,player,slot,name,founded,upkeep_since,yields_since) VALUES(?,?,?,?,?,?,?)')
      .bind(county,'private-'+i,slot,'City '+i,levyStart-2700000,levyStart-150000,levyStart-150000).run()
    for(const [kind,n] of [['cavalry',cavalry],['cavalry',cavalry],['cavalry',cavalry],['infantry',20],['scouts',2]])
      db.prepare("INSERT INTO military_orders (id,county,slot,kind,quantity,started,seconds,finish,first_material,first_amount,second_material,second_amount) VALUES(?,?,?,?,?,?,1,?,'Iron',0,'Grain',0)")
       .bind(crypto.randomUUID(),county,slot,kind,n,t-300,t-300+n).run()
  }
  const call=async(i,now,body,status=body&&body!=='desk'?201:200)=>{
    const request=new Request('https://example.test/'+(body==='desk'?'?desk='+places[i]:''),body&&body!=='desk'?{method:'POST',
      headers:{'content-type':'application/json'},body:JSON.stringify({county:places[i],id:crypto.randomUUID(),...body})}:{})
    const result=await transportApi(request,db,'private-'+i,now,true)
    const data=await result.json()
    assert.equal(result.status,status,JSON.stringify([i,body,data.error]))
    assert.ok(!JSON.stringify(data).includes('private-'))
    return data
  }
  return {db,call}
}
const distant={castle:'siege',destination:'Philadelphia',target:1,quantity:20,kind:'infantry'}
test('Field supplies affect combat at impact, with delivery, cargo, raids and wagons reconciled offline',async()=>{
  for(const mode of ['hungry','raided','escorted','full']){
    const {call}=setup(['Erie','Philadelphia'])
    const start=await call(0,t,distant)
    const [force]=own(start).supplies
    const {mission:supply,seconds,need:amount}=force
    assert.ok(amount>1&&t+3*seconds<force.deadline)
    const load={supply,good:'Grain',amount}
    await call(1,t,load,409)
    await call(0,t,{...load,amount:amount+1},409)
    await call(0,t,{...load,good:'Gold'},409)
    if(mode!=='hungry'){
      const loaded=own(await call(0,t,load))
      assert.equal(loaded.stock.Grain,own(start).stock.Grain-amount)
      assert.equal(loaded.availableFleet.wagon,0)
      assert.equal(loaded.supplies[0].pending.Grain,amount)
      await call(0,t,load,409)
      const shipment=loaded.convoys[0].id
      if(mode==='raided'||mode==='escorted'){
        const raid={convoy:'raid',shipment,kind:'scouts',quantity:1}
        await call(1,t+1,raid)
        if(mode==='escorted')await call(0,t+2,{...raid,convoy:'escort',kind:'cavalry'})
      }
      const arrived=own(await call(0,t+seconds))
      assert.equal(arrived.supplies[0].delivered.Grain,mode==='raided'?Math.ceil(amount/2):amount)
      assert.equal(arrived.availableFleet.wagon,0)
      await call(0,t+2*seconds,{...load,good:'Iron'})
      await call(0,force.deadline-1,load,409)
    }
    const report=await call(0,start.battle.returned,'desk')
    const battle=report.battles[0]
    assert.equal(battle.attack,mode==='hungry'?50:mode==='raided'?Math.floor(100*fieldSupply(20,null,force.deadline-t,false,{Grain:Math.ceil(amount/2),Iron:amount}).scale):100)
    assert.equal(battle.hp===0,mode==='full'||mode==='escorted')
    assert.equal((await call(1,start.battle.returned,'desk')).shipments.length,0)
    assert.equal(own(await call(0,start.battle.returned)).availableFleet.wagon,1)
    await call(0,start.battle.returned,load,409)
  }
})

test('Reinforcements lose defense gradually and recover with both resources. Recall closes dispatch',async()=>{
  const {call}=setup(['Centre','Centre'])
  const {guild}=await call(0,t,{guild:'create',name:'Frontier'})
  await call(1,t,{guild:'join',code:guild.code})
  const sent=await call(0,t,{guild:'defend',kind:'infantry',quantity:10,destination:'Centre',target:2})
  const [{mission:supply,start,seconds}]=own(sent).supplies
  const defense=async time=>own(await call(1,time)).castle.defense
  assert.equal(await defense(start+6*3600),180)
  assert.equal(await defense(start+9*3600),135)
  const low=start+12*3600
  assert.equal(await defense(low),90)
  const load={supply,good:'Iron',amount:6}
  await call(0,low,load)
  assert.equal(await defense(low+seconds),90)
  await call(0,low+2*seconds,{...load,good:'Grain'})
  assert.equal(await defense(low+3*seconds),180)
  await call(0,low+4*seconds,{guild:'recall',id:sent.guild.orders[0].id})
  assert.equal(await defense(low+4*seconds),0)
  assert.deepEqual(own(await call(0,low+4*seconds)).supplies,[])
})

test('A rally uses each contributor’s own field supplies',async()=>{
  const {call}=setup(['Erie','Erie','Philadelphia'])
  const {guild}=await call(0,t,{guild:'create',name:'Frontier'})
  await call(1,t,{guild:'join',code:guild.code})
  const order={...distant,guild:'rally'}
  const first=await call(0,t,order)
  const rally=first.guild.orders[0].id
  await call(1,t,{...order,rally})
  const hit=await call(0,t,{...distant,rally})
  const [{mission:supply,need:amount,seconds}]=own(await call(1,t)).supplies
  await call(0,t,{supply,amount,good:'Iron'},409)
  await call(1,t,{supply,amount,good:'Iron'})
  await call(1,t+2*seconds,{supply,amount,good:'Grain'})
  assert.equal((await call(0,hit.battle.returned,'desk')).battles[0].attack,150)
})

test('Taxes follow actual reigns, exclude the ruler, stop at promotion, and reconcile across towns',async()=>{
  const {call}=setup(['Centre','Centre','Centre','Tioga'],95)
  const hit=(destination,quantity)=>({castle:'siege',kind:'cavalry',destination,target:1,quantity})
  const count='Centre · Count',king='Elk · King'
  const {guild}=await call(0,t,{guild:'create',name:'Frontier'})
  const begin=(await call(0,t,hit(count,70))).battle.returned
  const start=await call(0,begin)
  assert.equal(start.community.rulers[0].guild,'Frontier')
  assert.equal(own(start).tax.received,0)
  assert.equal(own(start).tax.paidRate,0)
  assert.equal(own(start).tax.receivedRate,.52)
  assert.equal(own(await call(3,begin+36000)).tax.Count,0)
  const tax=own(await call(1,begin+36000)).tax
  assert.equal(tax.Count,2)
  const mid=await call(0,begin+36000)
  assert.equal(own(mid).tax.received,4)
  assert.equal(JSON.stringify(await call(1,begin+36000)).includes(guild.code),false)
  const crown=(await call(0,begin+36000,hit(king,255))).battle.returned
  const after=await call(0,crown)
  assert.equal(after.community.rulers[1].end,crown)
  assert.equal(after.community.rulers[0].start,crown)
  assert.equal(own(after).tax.receivedRate,.26)
  const next=crown+36000
  assert.equal(own(await call(0,next)).tax.received,6)
  assert.equal(own(await call(1,next)).tax.King,1)
  assert.equal(own(await call(3,next)).tax.King,0)
})

test('Upgraded Town Hall levies reconcile through a hostile succession and appear in daily reports',async()=>{
  const {call}=setup(['Centre','Centre','Centre'])
  const hit={castle:'siege',destination:'Centre · Count',target:1,quantity:70,kind:'cavalry'}
  const begin=(await call(0,t,hit)).battle.returned
  await call(1,begin,{good:'Town Hall',level:1})
  const now=begin+36000
  const tax=async(i,at)=>own(await call(i,at)).tax
  assert.ok(Math.abs((await tax(0,now)).receivedRate-.533)<1e-6)
  assert.equal((await tax(1,now)).paidRate,.273)
  assert.equal((await call(0,now,'desk')).tax.received,4)
  const next=(await call(2,now,hit)).battle.returned
  const history=(await call(2,next)).community.rulers
  assert.equal(history[1].end,next)
  assert.equal(history[0].start,next)
  const a=await tax(0,next+36e4),b=await tax(1,next+36e4),c=await tax(2,next+36e4)
  assert.equal(a.received,4)
  assert.equal(c.received,53)
  assert.equal(a.Count+b.Count+c.Count,a.received+c.received)
})

test('Small supply shipments can be intercepted even if split into single goods',async()=>{
  const {call}=setup(['Erie','Philadelphia'])
  const [{mission:supply,seconds}]=own(await call(0,t,distant)).supplies
  const shipment=own(await call(0,t,{supply,good:'Grain',amount:1})).convoys[0].id
  await call(1,t+1,{convoy:'raid',shipment,kind:'scouts',quantity:1})
  assert.equal(own(await call(0,t+seconds)).supplies[0].delivered.Grain,0)
})

test('Mixed forces march together, draw supplies once, and release each type on return',async()=>{
  const {db,call}=setup(['Erie','Philadelphia'])
  db.prepare("INSERT INTO military_orders (id,county,slot,kind,quantity,started,seconds,finish,first_material,first_amount,second_material,second_amount) VALUES(?,'Erie',1,'cannons',5,?,1,?,'Iron',0,'Grain',0)")
    .bind(crypto.randomUUID(),t-100,t-95).run()
  const units={infantry:3,cavalry:55,cannons:5,scouts:1}
  const order={castle:'siege',destination:'Philadelphia',target:1,units}
  for(const bad of [null,[],{},{cannons:3,infantry:2},{cannons:6,cavalry:10},{scouts:1.2},{rangers:-1},{infantry:'1'},{fake:1},{infantry:1,frigate:1}]){
    await call(0,t,{...order,units:bad},409)
  }
  await call(0,t,{...distant,units},409)
  const initial=own(await call(0,t))
  const start=await call(0,t,order),away=own(start)
  const {returned,arrives}=start.battle
  assert.equal(away.castle.away,64)
  assert.equal(away.supplies.length,1)
  assert.equal(away.supplies[0].quantity,64)
  assert.deepEqual(away.supplies[0].units,units)
  assert.deepEqual(away.upkeep,initial.upkeep)
  assert.deepEqual((await call(0,t,'desk')).movements[0].units,units)
  await call(0,t,order,409)
  for(const [k,n] of Object.entries(units))assert.equal(away.troops[k],initial.troops[k]-n)
  assert.ok(arrives>t&&returned>arrives)
  assert.equal((await call(0,arrives,'desk')).battles.length,0)
  const report=(await call(0,returned,'desk')).battles[0]
  assert.deepEqual(report.units,units)
  assert.equal(report.outcome.survivors,64)
  assert.deepEqual(own(await call(0,returned)).troops,initial.troops)
  const loot=await call(0,returned,{...order,castle:'loot',good:'Fish',units:{scouts:1,cavalry:3}})
  assert.equal(own(loot).castle.away,4)
})

test('Hourly stock change agrees with net production, even on a march and at capacity',async()=>{
  const {hourlyBalance}=await import('../shared/buildings.mjs')
  const {call}=setup(['Erie','Philadelphia'])
  const city=own(await call(0,t,distant))
  const later=own(await call(0,t+3600))
  assert.equal(city.upkeep.Fish,29.2)
  for(const g of Object.keys(city.rates)){
    const {rate,net}=hourlyBalance(city,g)
    assert.equal(net,city.rates[g]-city.upkeep[g])
    assert.ok(Math.abs(later.stock[g]-city.stock[g]-rate)<1,g)
  }
  assert.ok(hourlyBalance(city,'Fish').rate<0)
  assert.equal(hourlyBalance(city,'Iron').rate,0)
})
