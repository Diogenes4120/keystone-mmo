import {readFileSync} from 'node:fs'
import {strict as assert} from 'node:assert'
import {openGame} from '../server/database.mjs'
import {transportApi} from '../db/transport.mjs'
import {profileApi} from '../db/profile.mjs'
import {enroll} from '../db/identity.mjs'
const db=openGame(':memory:')
try{
  const world=readFileSync('private/Real-Philadelphia.sql','utf8')
  db.restore(world)
  const city=db.prepare('SELECT player, county, name FROM cities').bind().all().results[0]
  assert.equal(city.name,'Real Philadelphia')
  const data=await (await transportApi(new Request('https://example.com/api/transport'),db,city.player)).json()
  assert(data.cities.some(c=>c.mine&&c.name===city.name&&c.castle))
  const profile=await (await profileApi(new Request('https://example.com/api/profile'),db,city.player)).json()
  assert.equal(profile.home.county,'Philadelphia')
  assert.notEqual(await enroll(db,{subject:'test:other',email:'other@example.com'}),city.player)
  assert.throws(()=>db.restore(world),/empty world/)
  console.log('Verified the restored world and the reserved Philadelphia holding in temporary memory.')
}finally{db.close()}
