import assert from 'node:assert/strict'
import { test } from 'node:test'
import {database} from './sqlite.mjs'
import { readFileSync } from 'node:fs'
import { citiesApi } from '../db/cities.mjs'
import counties from '../db/counties.json' with {type:'json'}

const url='https://example.test/api/cities'
function add(db,player,county,name){
  return citiesApi(new Request(url,{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({county,name,player:'ignored'})}),db,player)
}

test('Only signed-in players can build in a real county with a name',async()=>{
  const db=database()
  assert.equal((await add(db,null,'Clinton','My city')).status,401)
  assert.equal((await add(db,'a','Other','My city')).status,400)
  assert.equal((await add(db,'a','Clinton','   ')).status,400)
  assert.equal((await add(db,'a','Clinton','x'.repeat(33))).status,400)
  const atlas=JSON.parse(readFileSync('shared/map.mjs','utf8').split('const atlas=')[1].trim().slice(0,-1))
  assert.deepEqual(atlas.provinces.map(p=>p.name).sort(),counties)
})

test('One city per player and five distinct players per county',async()=>{
  const db=database()
  const first=await add(db,'account-A','Union','  New Hope  ')
  assert.equal(first.status,201)
  assert.deepEqual((await first.json()).cities,[{county:'Union',slot:1,name:'New Hope',mine:1}])
  const duplicate=await add(db,'account-A','Union','Twice')
  assert.equal(duplicate.status,409)
  const attempts=await Promise.all(Array.from({length:10},(_,i)=>add(db,'other-'+i,'Union','City '+i)))
  assert.equal(attempts.filter(r=>r.status===201).length,4)
  assert.equal(attempts.filter(r=>r.status===409).length,6)
  const other=await add(db,'account-A','Clinton','Second county')
  assert.equal(other.status,409)
  assert.match((await other.json()).error,/only one city/)
  const snapshot=await (await citiesApi(new Request(url),db,'account-A')).json()
  assert.equal(snapshot.cities.filter(c=>c.county==='Union').length,5)
  assert.equal(snapshot.cities.filter(c=>c.mine).length,1)
  assert.equal(snapshot.cities.length,5)
  assert(!JSON.stringify(snapshot).includes('account-A'))
})

test('Simultaneous claims in different counties can only found one city',async()=>{
  const db=database()
  const results=await Promise.all(['Erie','Tioga','Centre'].map(county=>add(db,'a',county,'Home')))
  assert.deepEqual(results.map(r=>r.status).sort(),[201,409,409])
  const rows=await (await citiesApi(new Request(url),db,'a')).json()
  assert.equal(rows.cities.length,1)
})
