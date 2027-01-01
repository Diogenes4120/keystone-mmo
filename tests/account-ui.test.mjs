import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'

const source=readFileSync('public/email.js','utf8').replace("import('/keystone-auth-sdk.js?v=26')","fakeSdk")
async function page({saved=false,configured=true,search='?account=signup'}={}){
  const events={},fields={},calls=[]
  const field=id=>fields[id]??={value:'',setAttribute(){},addEventListener(){},querySelectorAll(){return []}}
  const user={email:'mayor@example.org',uid:'test',emailVerified:false,
    async reload(){user.emailVerified=user.verifiedOnServer},
    async getIdToken(fresh){assert.equal(fresh,true);return 'verified-test-token'}}
  const auth={currentUser:saved?user:null,async authStateReady(){}}
  const fakeSdk={
    initializeApp(){},initializeAuth:()=>auth,onAuthStateChanged(){},
    async createUserWithEmailAndPassword(_,email,password){
      assert.equal(email,user.email)
      assert.equal(password,'test-only')
      auth.currentUser=user
      return {user}
    },
    async sendEmailVerification(){calls.push('verify')},
    async sendPasswordResetEmail(){calls.push('reset')}
  }
  const account=runInNewContext(source+'\nkeystoneAccount',{
    document:{getElementById:field,visibilityState:'visible',addEventListener:(k,f)=>events[k]=f},
    window:{addEventListener:(k,f)=>events[k]=f},fakeSdk,URLSearchParams,Response,Headers,setTimeout(){},
    location:{search,reload(){calls.push('reload')}},
    localStorage:{getItem:()=>1,setItem(){}},
    async fetch(path,init){
      assert.equal(path,'/api/account')
      if(init.method==='POST'){
        assert.equal(init.headers['X-Keystone-Token'],'verified-test-token')
        assert.equal(init.body,'{}')
        calls.push('enroll')
      }
      return Response.json({config:configured?{projectId:'test-project'}:null})
    }
  })
  field('playerDialog').open=true
  user.verifiedOnServer=saved
  await account.ready
  if(!account.active)account.welcome()
  return {account,user,fields,calls,events}
}
const flush=()=>new Promise(resolve=>setImmediate(resolve))
test('Signup waits for verification and refreshes the identity when the player returns',async()=>{
  const {fields,user,account,calls,events}=await page()
  assert.equal(fields.accountSubmit.textContent,'Create account')
  fields.accountEmail.value=user.email
  fields.accountPassword.value='test-only'
  fields.emailForm.onsubmit({preventDefault(){}})
  await flush()
  assert.equal(fields.accountPassword.value,'')
  assert.equal(fields.verificationStep.hidden,false)
  await fields.checkEmail.onclick()
  assert.deepEqual(calls,['verify'])
  assert.equal((await account.request('/api/transport')).status,401)
  user.verifiedOnServer=true
  events.visibilitychange()
  await flush()
  assert.deepEqual(calls,['verify','enroll','reload'])
})
test('A fresh tab rechecks an older session after email verification',async()=>{
  const {account,calls}=await page({saved:true})
  assert.equal(account.active,true)
  assert.deepEqual(calls,['enroll'])
})
test('Reset returns to login and an unconfigured site never accepts credentials',async()=>{
  const {fields,calls}=await page({search:'?account=login'})
  assert.equal(fields.accountSubmit.textContent,'Log in')
  fields.resetMode.onclick()
  fields.accountEmail.value='mayor@example.org'
  fields.emailForm.onsubmit({preventDefault(){}})
  await flush()
  assert.deepEqual(calls,['reset'])
  assert.equal(fields.accountSubmit.textContent,'Log in')
  assert.equal((await page({configured:false})).fields.emailForm.hidden,true)
})

function profilePage(profile){
  const events={},fields={},calls=[]
  const field=id=>fields[id]??={hidden:false,setAttribute(){},after(){},querySelector:field,showModal(){calls.push('profile')}}
  const card=runInNewContext(readFileSync('public/profile.js','utf8')+'\nplayerCard',{
    document:{getElementById:field,querySelector:()=>null,createElement:()=>({style:{}})},
    window:{addEventListener:(event,fn)=>events[event]=fn},
    keystoneAccount:{ready:Promise.resolve(),request:async()=>Response.json(profile)},
    goHome:()=>calls.push(['map',card.homeCounty()]),
    mayorsDesk:{openHome:home=>calls.push(['desk',home.county])}
  })
  return {card,calls,start:events.pageshow}
}

test('Login opens the profile home and desk once, even with multiple holdings',async()=>{
  const {card,calls,start}=profilePage({mine:true,registered:true,home:{county:'Tioga',name:'Home'}})
  const holdings=[{mine:true,county:'Adams · Count',role:'Count'},{mine:true,county:'York'},{mine:true,county:'Tioga'}]
  card.sync(holdings)
  await start({persisted:false})
  card.sync(holdings)
  await start({persisted:true})
  assert.deepEqual(calls,[['map','Tioga'],['desk','Tioga']])
  assert.equal(card.homeCounty(),'Tioga')
})
test('Players without a holding can choose their first county before receiving reports',async()=>{
  const {card,calls,start}=profilePage({mine:true,registered:true,home:null})
  await start({persisted:false})
  card.sync([{county:'Centre',mine:false}])
  assert.equal(card.homeCounty(),undefined)
  card.sync([{county:'Centre',mine:false},{county:'Erie',mine:true}])
  assert.equal(card.homeCounty(),'Erie')
  assert.deepEqual(calls,[])
})
