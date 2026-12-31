import test from 'node:test'
import assert from 'node:assert/strict'
import {database} from './sqlite.mjs'
import {transportApi} from '../db/transport.mjs'
import {atlas} from '../shared/map.mjs'

test('World ranks combine cities and trained units, hide account IDs, and count only completed external trade',async()=>{
  const db=database()
  const east=atlas.provinces.find(p=>p.region===2).name
  const add=db.prepare('INSERT INTO cities(county,player,slot,name,founded) VALUES(?,?,?,?,?)')
  add.bind('Centre','private-owner',1,'Main',100).run()
  add.bind(east,'private-owner',1,'Annex',110).run()
  add.bind(east,'private-rival',2,'River',110).run()
  const ranks=async now=>{
    const res=await transportApi(new Request('https://test.example/api/transport?rankings=1'),db,'private-owner',now)
    assert.equal(res.status,200)
    const data=await res.json()
    assert.ok(!JSON.stringify(data).includes('private-'))
    assert.equal(data.entries.length,2)
    return [data.entries.find(e=>e.mine),data.entries.find(e=>!e.mine)]
  }
  const send=db.prepare("INSERT INTO shipments(id,origin,sender,destination,recipient,vehicle,good,amount,departure,arrival) VALUES(?,?,?,?,?,'wagon',?,?,?,?)")
  send.bind('a','Centre',1,east,2,'Lumber',9,200,500).run()
  send.bind('b','Centre',1,east,1,'Lumber',20,200,300).run()
  send.bind('c',east,2,'Centre',1,'Lumber',3,200,500).run()
  db.prepare("INSERT INTO military_orders (id,county,slot,kind,quantity,started,seconds,finish,first_material,first_amount,second_material,second_amount) VALUES('a','Centre',1,'infantry',5,200,15,275,'Iron',5,'Grain',5)").bind().run()
  db.prepare("INSERT INTO upgrades(county,slot,good,level,built,increment,first_material,first_amount,second_material,second_amount,started) VALUES('Centre',1,'Iron',2,250,0.5,'Stone',6,'Coal',4,220)").bind().run()
  const [a,b]=await ranks(220)
  assert.equal(a.name,'Main')
  assert.equal(a.sites.length,2)
  assert.equal(a.economy,172)
  assert.equal(a.army,1)
  assert.equal(a.ranks.world,1)
  assert.equal(b.ranks.world,2)
  assert.equal(a.ranks.battles,b.ranks.battles)
  assert.equal((await ranks(499))[0].trade,0)
  const [after,other]=await ranks(500)
  assert.equal(after.trade,9)
  assert.equal(other.trade,-3)
  assert.equal(after.army,5)
  assert.equal(after.economy,172.44)
  assert.equal(after.world,3)
})
