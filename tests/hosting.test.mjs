import test from 'node:test'
import assert from 'node:assert/strict'
import worker from '../server/worker.mjs'
import {database} from './sqlite.mjs'

test('Standalone API accepts no unauthenticated access to game data',async()=>{
  const env={DB:database(),FIREBASE_PROJECT_ID:'test-keystone',FIREBASE_WEB_API_KEY:'AIza'+'x'.repeat(35),PRIVATE:'untouched'}
  const request=(route,init)=>worker.fetch(new Request('https://game.example/api/'+route,init),env)
  const data=await (await request('account')).json()
  assert(!JSON.stringify(data).includes('untouched'))
  const write={method:'POST',headers:{'content-type':'application/json'},body:'{}'}
  for(const path of ['account','profile','cities','transport','town-hall']){
    assert.equal((await request(path,write)).status,401)
    if(path!=='account'&&path!=='town-hall')assert.equal((await request(path)).status,401)
  }
  assert.equal((await request('account',{...write,headers:{...write.headers,origin:'https://bad.example'}})).status,403)
  assert.equal((await request('transport?rankings=1')).status,401)
  assert.equal((await request('unknown')).status,404)
})
