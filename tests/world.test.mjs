import test from 'node:test'
import assert from 'node:assert/strict'
import {database} from './sqlite.mjs'
import {transportApi} from '../db/transport.mjs'
import {citiesApi} from '../db/cities.mjs'
const request=body=>new Request('https://game.test/',body?{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)}:{})
const account=p=>'hidden-identity-'+p
function setup(){
  const db=database()
  const start=Math.floor(Date.now()/1000)
  async function found(p,county='Centre',name='Fort '+p){
    const result=await citiesApi(request({county,name}),db,account(p))
    return result.status
  }
  async function call(p,body,code=body?201:200,offset=0){
    const result=await transportApi(request(body&&{id:crypto.randomUUID(),council:'world',...body}),db,account(p),start+offset,true)
    const d=await result.json()
    assert.equal(result.status,code,d.error)
    assert(!JSON.stringify(d).includes('hidden-identity'))
    return d
  }
  return {found,call}
}
test('First founding announces the player once to everyone. Blocked attempts to found a second city do not announce',async()=>{
  const {found,call}=setup()
  assert.equal(await found(1),201)
  assert.equal(await found(1),409)
  assert.equal(await found(1,'Erie'),409)
  const before=(await call(1)).community.world
  assert.equal(before.length,1)
  assert.equal(before[0].from,'Centre/1')
  assert.equal(before[0].county,'Centre')
  assert.equal(before[0].kind,'welcome')
  assert.deepEqual((await call(2)).community.world,before)
  await found(2)
  assert.equal((await call(1)).community.world.length,2)
})
test('World posts use signed-in city identities and cannot forge notices or expose private mail',async()=>{
  const {found,call}=setup()
  await call(1,{message:'Before founding'},409)
  await found(1)
  await found(2)
  await call(1,{message:' '},409)
  await call(1,{message:'a'.repeat(501)},409)
  const post={id:crypto.randomUUID(),message:' Trade lumber? ',kind:'title',role:'King',from:'Centre/2',sent:0}
  await call(1,post)
  await call(1,{message:'Too fast'},409)
  await call(1,post,409,4)
  await call(1,{council:'letter',contact:'Centre/2',message:'Private'})
  await call(1,{guild:'create',council:undefined,name:'Oak'})
  await call(1,{council:'chat',message:'Guild only'})
  const data=await call(2)
  assert.equal(data.community.world.length,3)
  const item=data.community.world.at(-1)
  assert.equal(item.from,'Centre/1')
  assert.equal(item.kind,'chat')
  assert.equal(item.body,'Trade lumber?')
  assert(item.sent>0)
  assert.equal(data.community.mail.length,1)
  assert.equal(data.community.mail[0].body,'Private')
  assert.deepEqual((await call(3)).community.world,data.community.world)
})
