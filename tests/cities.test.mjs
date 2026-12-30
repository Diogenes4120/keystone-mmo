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
  assert.equal(other.status,201)
  const snapshot=await (await citiesApi(new Request(url),db,'account-A')).json()
  assert.equal(snapshot.cities.filter(c=>c.county==='Union').length,5)
  assert.equal(snapshot.cities.filter(c=>c.mine).length,2)
  assert.equal(snapshot.cities.length,6)
  assert(!JSON.stringify(snapshot).includes('account-A'))
})
