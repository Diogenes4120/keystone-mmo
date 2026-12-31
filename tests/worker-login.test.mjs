import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {readFileSync,readdirSync} from 'node:fs'
import {build} from 'esbuild'
import {SignJWT,importPKCS8} from 'jose'
import {Miniflare} from 'miniflare'

// Exercise the actual Worker fetch and certificate path. Everything, including
// the signing certificate, is local to this isolated test realm.
test('Cloudflare Worker handles Firebase key retrieval, verified login and a fresh profile',async t=>{
  const pem=execFileSync('openssl',['req','-new','-newkey','rsa:2048','-nodes','-x509','-days','1',
    '-subj','/CN=local.test','-keyout','-','-out','-'],{encoding:'utf8',stdio:['ignore','pipe','ignore']})
  const key=await importPKCS8(pem.match(/-----BEGIN PRIVATE KEY-----[^]*?-----END PRIVATE KEY-----/)[0],'RS256')
  const cert=pem.slice(pem.indexOf('-----BEGIN CERTIFICATE'))
  const project='demo-keystone-test',now=Math.floor(Date.now()/1000)
  const token=verified=>new SignJWT({iss:'https://securetoken.google.com/'+project,aud:project,sub:'mayor',
    auth_time:now,iat:now,exp:now+3600,email:'mayor@example.test',email_verified:verified,
    firebase:{sign_in_provider:'password'}}).setProtectedHeader({alg:'RS256',kid:'test'}).sign(key)
  const bundle=await build({entryPoints:['server/worker.mjs'],bundle:true,write:false,format:'esm'})
  const requests=[]
  const worker=new Miniflare({
    modules:true,script:bundle.outputFiles[0].text,compatibilityDate:'2026-05-15',
    bindings:{FIREBASE_PROJECT_ID:project,FIREBASE_WEB_API_KEY:'AIza'+'x'.repeat(35)},d1Databases:['DB'],
    outboundService:async req=>{
      requests.push(req.url)
      if(requests.length===1)return Response.redirect('https://example.invalid/redirect')
      return Response.json({test:cert})
    }
  })
  t.after(()=>worker.dispose())
  const db=await worker.getD1Database('DB')
  for(const name of readdirSync('drizzle').filter(f=>f.endsWith('.sql')).sort()){
    const sql=readFileSync('drizzle/'+name,'utf8')
    await db.batch(sql.split('--> statement-breakpoint').filter(s=>s.trim()).map(s=>db.prepare(s)))
  }
  const session=await token(true)
  const send=(path,credential,body)=>worker.dispatchFetch('https://game.test/api/'+path,{
    method:body?'POST':'GET',headers:{'Content-Type':'application/json','X-Keystone-Token':credential},
    body:body?JSON.stringify(body):undefined
  })
  const unavailable=await send('account',session,{})
  assert.equal(unavailable.status,503)
  assert.match((await unavailable.json()).error,/verification service/)
  assert.equal((await send('account',await token(false),{})).status,401)
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM player_logins').first()).n,0)
  assert.equal((await send('account',session,{})).status,200)
  const profile=await (await send('profile',session)).json()
  assert.equal(profile.registered,false)
  assert.equal(profile.home,null)
  const created=await send('profile',session,{name:'Test Mayor',portrait:null,bio:'',revision:null})
  assert.equal((await created.json()).registered,true)
  assert.equal((await send('account',session,{})).status,200)
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM player_logins').first()).n,1)
  assert.equal(requests.length,2)
  assert.ok(requests.every(url=>url==='https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com'))
})
