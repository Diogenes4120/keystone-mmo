import test from 'node:test'
import assert from 'node:assert/strict'
import {database} from './sqlite.mjs'
import {transportApi} from '../db/transport.mjs'
import {citiesApi} from '../db/cities.mjs'
const mine=d=>d.cities.find(c=>c.mine)
const t=90000
const url='https://test.example/'
const request=body=>new Request(url,body?{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({id:crypto.randomUUID(),county:'Centre',...body})}:{})
function setup(){
  const db=database()
  for(let i=1;i<=3;i++)db.prepare('INSERT INTO cities(county,player,slot,name,founded) VALUES(?,?,?,?,?)').bind('Centre','secret-'+i,i,'Fort '+i,100).run()
  async function api(p,now,order,status=order?201:200){
    const r=await transportApi(request(order),db,'secret-'+p,now,!order?.spy)
    const data=await r.json()
    assert.equal(r.status,status,data.error)
    assert.ok(!JSON.stringify(data).includes('secret-'))
    return data
  }
  return {api,db}
}
const pact=(contact,order)=>({council:'diplomacy',contact:'Centre/'+contact,order})
const train=(military,quantity=1)=>({military,quantity})
const attack={castle:'siege',quantity:1,kind:'infantry',destination:'Centre',target:2}
test('Only first founding grants a 72-hour shield, including all holdings. No hostile orders until release',async()=>{
  const {api,db}=setup()
  for(const county of ['Union','Erie'])assert.equal((await citiesApi(request({county,name:county}),db,'secret-4')).status,201)
  const now=Math.floor(Date.now()/1000)
  const s=await api(4,now)
  assert.equal(s.community.shield,mine(s).founded+259200)
  assert(s.cities.filter(c=>c.mine).every(c=>c.protectedUntil===s.community.shield))
  await api(4,now,pact(1,'war'),409)
  await api(4,now,{council:'release'})
  await citiesApi(request({county:'Clinton',name:'New'}),db,'secret-4')
  assert.equal((await api(4,now)).community.shield,0)
  await api(1,100,train('barracks'))
  await api(1,t,train('infantry',5))
  db.prepare('UPDATE cities SET protected_until=? WHERE slot=2').bind(t+500).run()
  await api(1,t+100,attack,409)
  await api(1,t+100,{spy:'infantry',origin:'Centre',destination:'Centre',target:2},409)
  await api(1,t+500,attack)
})
test('Workforce, research completion, training limits and Town Hall growth are enforced on the server',async()=>{
  const {api}=setup()
  await api(1,100,train('barracks'))
  const first=mine(await api(1,t))
  const workers=mine(await api(1,t,{council:'workers',subject:'Iron',amount:10}))
  assert.equal(workers.civic.free,102)
  assert.equal(workers.rates.Iron,first.rates.Iron*1.2)
  await api(1,t,{council:'research',subject:'Industry'})
  await api(1,t+30,{council:'research',subject:'Industry'},409)
  assert.equal(mine(await api(1,t+59)).rates.Iron,workers.rates.Iron)
  assert.equal(mine(await api(1,t+60)).rates.Iron,first.rates.Iron*1.25)
  const queue=mine(await api(1,t+60,train('infantry',100)))
  assert.equal(queue.civic.free,2)
  await api(1,t+61,{council:'workers',subject:'Fish',amount:3},409)
  await api(1,t+2000,train('infantry',3),409)
  await api(1,t+2000,{good:'Town Hall',level:1})
  assert.equal(mine(await api(1,t+2030)).civic.free,52)
})
test('Wounded soldiers return to reserve once, with upkeep. Hospital upgrades increase recovery',async()=>{
  const {api,db}=setup()
  await api(1,100,train('barracks'))
  await api(1,t,train('infantry',12))
  db.prepare("INSERT INTO battle_losses(event,county,slot,side,kind,quantity,effective) VALUES('event','Centre',1,'attack','infantry',8,?)").bind(t+200).run()
  const heal={council:'heal',subject:'infantry',amount:2}
  assert.equal(mine(await api(1,t+200)).civic.wounded.infantry,2)
  const queued=mine(await api(1,t+200,heal))
  assert.equal(queued.troops.infantry,4)
  await api(1,t+201,heal,409)
  const recovered=mine(await api(1,t+260,{good:'Hospital',level:1}))
  assert.equal(recovered.troops.infantry,6)
  assert.equal(recovered.upkeep.Grain,.6)
  assert.equal(mine(await api(1,t+290)).civic.hospital,2)
  await api(1,t+300,heal,409)
})
test('Agreements require consent, block attacks, and handle peace and pact expiration',async()=>{
  const {api}=setup()
  await api(1,100,train('barracks'))
  await api(1,t,train('infantry',3))
  await api(1,t+90,pact(2,'alliance'))
  await api(1,t+90,pact(2,'accept'),409)
  await api(2,t+90,pact(1,'accept'))
  await api(1,t+100,attack,409)
  await api(1,t+100,pact(2,'end'))
  await api(2,t+150,pact(1,'war'),409)
  await api(2,t+86500,pact(1,'war'))
  await api(1,t+86501,pact(2,'peace'))
  await api(2,t+86502,pact(1,'accept'))
  await api(1,t+87000,attack,409)
  await api(1,t+180000,pact(2,'nap'))
  await api(2,t+180000,pact(1,'accept'))
  await api(1,t+180001,attack,409)
  await api(1,t+180000+259200,attack)
})
test('Guild grants move only funded Gold. Letters are private and chat stays with the guild',async()=>{
  const {api}=setup()
  const code=(await api(1,t,{guild:'create',name:'Oak'})).guild.code
  await api(2,t,{guild:'join',code})
  const before=mine(await api(1,t)).treasury.balance
  const gift={council:'grant',amount:6,note:'Wall fund',slot:2}
  await api(1,t,{...gift,council:'deposit'})
  await api(2,t,gift,409)
  assert.equal(mine(await api(1,t,gift)).treasury.balance,before-6)
  await api(1,t,gift,409)
  assert.equal(mine(await api(2,t)).treasury.balance,before+6)
  const message='Bring supplies'
  await api(1,t,{council:'letter',contact:'Centre/2',message})
  await api(1,t,{council:'chat',message:'Rally'})
  const inbox=(await api(2,t)).community.mail
  assert.equal(inbox.length,2)
  assert.equal(inbox[1].unread,true)
  assert.equal((await api(3,t)).community.mail.length,0)
  await api(2,t,{council:'read',contact:'Centre/1'})
  assert.equal((await api(2,t)).community.mail[1].unread,false)
})
test('Market history and personal cash flow update on delivery, using the contracted price',async()=>{
  const {api}=setup(),id=crypto.randomUUID()
  await api(1,4000,{market:'post',id,good:'Iron',vehicle:'wagon',amount:4,price:11})
  const trip=await api(2,4000,{market:'accept',id})
  assert.equal(trip.community.history.length,0)
  const arrival=trip.trips[0].arrival
  assert.equal((await api(1,arrival)).community.prices[0].sales,11)
  assert.equal((await api(2,arrival)).community.prices[0].purchases,11)
  const spectator=(await api(3,arrival)).community
  assert.equal(spectator.history[0].amount,4)
  assert.equal(spectator.prices[0].sales,0)
})
test('Production and recruiting bonuses start at completion and stay local to each city',async()=>{
  const {api,db}=setup()
  await api(1,100,train('barracks'))
  await api(1,t,{council:'research',subject:'Naval'},409)
  await api(1,t,{council:'research',subject:'Military'})
  const training=mine(await api(1,t+60,train('infantry')))
  assert.equal(training.training.finish,t+74)
  const before=mine(await api(1,t+60,{council:'research',subject:'Commerce'}))
  assert.equal(before.treasury.rate,10)
  assert.equal(mine(await api(1,t+120)).treasury.rate,10.5)
  assert.equal(mine(await api(2,t+120)).treasury.rate,10)
  const ranks=async()=> (await (await transportApi(new Request(url+'?rankings=1'),db,'secret-1',t+120)).json()).entries.find(e=>e.mine)
  const original=await ranks()
  await api(1,t+120,{council:'workers',subject:'Iron',amount:10})
  assert.equal((await ranks()).economy,original.economy+1.74)
})
