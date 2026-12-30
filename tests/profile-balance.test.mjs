import test from 'node:test'
import assert from 'node:assert/strict'
import {database} from './sqlite.mjs'
import {transportApi} from '../db/transport.mjs'
import {profileApi,canPlay,validPortrait} from '../db/profile.mjs'
import {hallCost,hospitalCost,watchCost,castleCost,crewSize,siegePower} from '../shared/buildings.mjs'

const url='https://test.example/'
const profile={name:"Elk Ridge",bio:'Merchant of the North',revision:null,portrait:null}
const testJpeg='data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAMCAgICAgMCAgIDAwMDBAYEBAQEBAgGBgUGCQgKCgkICQkKDA8MCgsOCwkJDRENDg8QEBEQCgwSExIQEw8QEBD/2wBDAQMDAwQDBAgEBAgQCwkLEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBD/wAARCADAAMADAREAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAn/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFgEBAQEAAAAAAAAAAAAAAAAAAAUI/8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAwDAQACEQMRAD8Amk1WiAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAP//Z'
const post=body=>({method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)})
function game(){
  const db=database()
  const api=async(who,body,status=200,path='')=>{
    const res=await profileApi(new Request(url+path,body?post(body):{}),db,who,500)
    const data=await res.json()
    assert.equal(res.status,status,data.error)
    assert(!JSON.stringify(data).includes('secret-'))
    return data
  }
  const add=(who,slot)=>db.prepare("INSERT INTO cities(county,slot,player,name,founded) VALUES('Centre',?,?,'Pine',100)").bind(slot,who).run()
  return {db,api,add}
}
test('Signup, returning players, existing cities, distinct handles and edit ownership',async()=>{
  const {db,api,add}=game()
  const a='secret-1',b='secret-2'
  await api(null,undefined,401)
  await api(null,profile,401)
  assert.equal(await canPlay(db,a),false)
  const first=await api(a,profile)
  assert.equal(await canPlay(db,a),true)
  assert.equal(first.registered,true)
  assert.equal(first.holdings,0)
  assert.equal((await api(a)).name,profile.name)
  await api(b,{...profile,name:'elk ridge'},409)
  add(a,1);add(b,2)
  assert.equal(await canPlay(db,b),true)
  const stranger=await api(b,null,200,'?home=Centre/1')
  assert.equal(stranger.name,profile.name)
  assert(!stranger.mine&&!stranger.revision)
  await api(b,{...profile,revision:first.revision},403,'?home=Centre/1')
  await api(b,{...profile,name:'River',revision:first.revision},409)
  const edited=await api(a,{...profile,name:'Oak',revision:first.revision})
  assert.equal(edited.home.key,'Centre/1')
  await api(a,{...profile,revision:first.revision},409)
  const transport=async path=>(await transportApi(new Request(url+path),db,b,600)).json()
  assert.equal((await transport('')).community.people.find(p=>p.key==='Centre/1').name,'Oak')
  assert.equal((await transport('?rankings=1')).entries.find(e=>!e.mine).name,'Oak')
})
test('Portrait format, ownership, persistence and removal',async()=>{
  const {api,add}=game()
  add('a',1)
  assert(validPortrait(testJpeg))
  for(const portrait of ['data:image/svg+xml,<svg/>','https://example.org','data:image/jpeg;base64,/9j/','x'.repeat(99000)])
    await api('a',{...profile,portrait},400)
  await api('a',{...profile,name:'  '},400)
  await api('a',{...profile,bio:'a'.repeat(241)},400)
  const saved=await api('a',{...profile,portrait:testJpeg})
  assert.equal((await api('b',null,200,'?home=Centre/1')).portrait,testJpeg)
  await api('a',{...profile,revision:saved.revision})
  assert.equal((await api('a')).portrait,null)
})
test('Advanced construction spreads demand and assault rules keep intact walls defensible',()=>{
  for(const cost of [hallCost,hospitalCost,watchCost,castleCost]){
    assert(cost(9).every(v=>['Stone','Lumber'].includes(v.name)))
    assert(cost(10).some(v=>!['Stone','Lumber'].includes(v.name)))
    assert(cost(10).every((v,i)=>v.amount>cost(9)[i].amount))
    assert.deepEqual(cost(50),[])
  }
  const horse={kind:'cavalry',quantity:100}
  const guns={kind:'cannons',quantity:125,escort:'infantry'}
  assert.equal(siegePower([horse],0,1300,25).damage,500)
  assert.equal(siegePower([guns],4500,550,10).damage,224)
  assert.equal(siegePower([guns],4500,1,10).damage,0)
  assert.equal(siegePower([guns],0,550,10).damage,550)
  assert.equal(crewSize('cannons'),2)
})
test('Cannon crews reserve two people throughout training and service',async()=>{
  const {db,add}=game()
  add('a',1)
  const call=async (now,military,quantity)=>{
    const r=await transportApi(new Request(url,military?post({county:'Centre',military,quantity,id:crypto.randomUUID()}):{}),db,'a',now,true)
    const data=await r.json()
    assert.equal(r.status,military?201:200,data.error)
    return data.cities[0]
  }
  await call(100,'barracks',1)
  const started=await call(20000,'cannons',2)
  assert.equal(started.civic.military,4)
  assert.equal((await call(20060)).civic.military,4)
  assert.equal((await call(20120)).civic.military,4)
})
