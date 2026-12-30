import test from 'node:test'
import assert from 'node:assert/strict'
import {database} from './sqlite.mjs'
import {dayRange} from '../db/desk.mjs'
import {transportApi} from '../db/transport.mjs'
test('Production days use Eastern time including clock changes',()=>{
  const hours=d=>{const [a,b]=dayRange(d);return (b-a)/3600}
  assert.equal(hours('2026-03-08'),23)
  assert.equal(hours('2026-11-01'),25)
  assert.equal(hours('2026-12-29'),24)
  assert.equal(dayRange('2026-02-31'),null)
})
test('Mayor owns reports, gross production carries fractions and trade crosses midnight',async()=>{
  const db=database()
  const [midnight]=dayRange('2026-12-29')
  const add=db.prepare('INSERT INTO cities(county,player,slot,name,founded) VALUES(?,?,?,?,?)')
  add.bind('Centre','mayor',1,'Pine',midnight-3650).run()
  add.bind('Clinton','other',1,'Port',midnight-3650).run()
  const post=async(t,body,hall=false)=>{
    const req=new Request('https://example.test',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})
    assert.equal((await transportApi(req,db,'mayor',t,hall)).status,201)
  }
  const read=async(city,day,player='mayor',status=200)=>{
    const res=await transportApi(new Request('https://example.test/?desk='+city+'&day='+day),db,player,midnight+7200)
    assert.equal(res.status,status)
    return res.json()
  }
  await post(midnight-1,{origin:'Centre',destination:'Clinton',recipient:1,vehicle:'wagon',good:'Iron',amount:6,id:crypto.randomUUID()})
  await post(midnight+300,{county:'Centre',good:'Lumber',level:1},true)
  const before=await read('Centre','2026-12-28')
  assert.equal(before.output.Iron,10)
  assert.equal(before.shipments.length,1)
  const after=await read('Centre','2026-12-29')
  assert.equal(after.output.Iron,17)
  assert.equal(after.output.Lumber,35)
  assert.equal(after.shipments.length,0)
  assert.equal((await read('Clinton','2026-12-29','other')).shipments[0].amount,6)
  await read('Centre','2026-12-29','other',403)
  await read('Centre','2026-12-30','mayor',400)
})
test('Production reports exclude output blocked by a full Storehouse',async()=>{
  const db=database()
  const [start]=dayRange('2026-12-29')
  db.prepare('INSERT INTO cities(county,player,slot,name,founded) VALUES(?,?,?,?,?)')
    .bind('Centre','mayor',1,'Full',start-86400*4).run()
  const r=await transportApi(new Request('https://example.test/?desk=Centre'),db,'mayor',start+7200)
  assert.deepEqual(Object.values((await r.json()).output),Array(8).fill(0))
})
