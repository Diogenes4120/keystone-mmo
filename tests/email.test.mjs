import test from 'node:test'
import assert from 'node:assert/strict'
import {SignJWT,generateKeyPair} from 'jose'
import {verifyIdentity,projectSettings,enroll,linkedPlayer} from '../db/identity.mjs'
import {database} from './sqlite.mjs'
import {profileApi,canPlay} from '../db/profile.mjs'

test('Only verified Firebase email/password identities from this project enter Keystone',async()=>{
  const {publicKey,privateKey}=await generateKeyPair('RS256')
  const project='test-keystone'
  const now=Math.floor(Date.now()/1000)
  const sample={iss:'https://securetoken.google.com/'+project,aud:project,sub:'mayor',
    auth_time:now,iat:now,exp:now+3600,email:'Mayor@example.com',email_verified:true,
    firebase:{sign_in_provider:'password'}}
  const token=(claims={})=>new SignJWT({...sample,...claims}).setProtectedHeader({alg:'RS256',kid:'test'}).sign(privateKey)
  const verify=t=>verifyIdentity(t,project,publicKey).catch(()=>null)
  assert.deepEqual(await verify(await token()),{subject:'test-keystone:mayor',email:'mayor@example.com'})
  for(const claims of [{email_verified:false},{email_verified:'true'},{exp:now-5},{iat:now+60},{auth_time:now+60},
    {firebase:{sign_in_provider:'anonymous'}},{iss:'https://wrong.example'},{aud:'other'},{sub:''},{email:null}])
    assert.equal(await verify(await token(claims)),null)
  const other=await generateKeyPair('RS256')
  assert.equal(await verifyIdentity(await token(),project,other.publicKey).catch(()=>null),null)
  assert.equal(await verify('invalid'),null)
  assert.equal(await verify(''),null)
})
test('Missing project settings never enable external signup and secrets stay private',()=>{
  assert.equal(projectSettings({}),null)
  assert.equal(projectSettings({FIREBASE_PROJECT_ID:'only-one-field'}),null)
  const config=projectSettings({FIREBASE_PROJECT_ID:'test-project',FIREBASE_WEB_API_KEY:'AIza'+'x'.repeat(35),OTHER:'internal'})
  assert.deepEqual(Object.keys(config),['projectId','apiKey','authDomain'])
})
import {emailKey} from '../db/identity.mjs'
test('The original seat can be claimed across devices by its verified email exactly once',async()=>{
  const db=database()
  const identity={subject:'project:first',email:'mayor@example.com'}
  db.prepare("INSERT INTO cities(county,slot,player,name,founded) VALUES('Philadelphia',1,'original','Bay',200)").bind().run()
  db.prepare("INSERT INTO mayor_claims VALUES(?,'original','Philadelphia',1,200)").bind(await emailKey('Mayor@example.com')).run()
  const other=await enroll(db,{subject:'project:other',email:'unrelated@example.com'})
  assert.notEqual(other,'original')
  assert.equal(await canPlay(db,other),false)
  assert.equal(await enroll(db,identity),'original')
  assert.equal(await enroll(db,{...identity,subject:'project:second'}),undefined)
  assert.equal(await linkedPlayer(db,identity.subject),'original')
  const profile=await (await profileApi(new Request('https://example.com'),db,'original')).json()
  assert.equal(profile.home.name,'Bay')
  assert(!JSON.stringify(profile).includes('@'))
})
test('A replacement city cannot inherit a stale reservation',async()=>{
  const db=database()
  const identity={subject:'project:x',email:'former@example.com'}
  db.prepare("INSERT INTO cities(county,slot,player,name,founded) VALUES('Philadelphia',1,'different','Bay',210)").bind().run()
  db.prepare("INSERT INTO mayor_claims VALUES(?,'original','Philadelphia',1,200)").bind(await emailKey(identity.email)).run()
  assert.equal(await enroll(db,identity),undefined)
})
