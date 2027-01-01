import {touch,status,sweep,vacation} from '../db/vacation.mjs'
import {settleBattles} from '../db/battles.mjs'
import {citiesApi} from '../db/cities.mjs'
import {profileApi,canPlay} from '../db/profile.mjs'
import {transportApi} from '../db/transport.mjs'
import {VerificationUnavailable,projectSettings,verifyIdentity,enroll,linkedPlayer} from '../db/identity.mjs'

const reply=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store'}})
const fail=(error,status)=>reply({error},status)
const endpoints=['/api/vacation','/api/account','/api/profile','/api/cities','/api/transport','/api/town-hall']
export async function api(request,env){
  const url=new URL(request.url),path=url.pathname
  if(!endpoints.includes(path))return fail('Not found.',404)
  const write=request.method==='POST'
  if(!write&&(request.method!=='GET'||path==='/api/town-hall'))return fail('Unsupported request.',405)
  if(write){
    if(request.headers.get('sec-fetch-site')==='cross-site'||
      (request.headers.has('origin')&&request.headers.get('origin')!==url.origin)||
      request.headers.get('content-type')?.split(';')[0].trim()!=='application/json')
      return fail('Invalid request.',403)
    if(Number(request.headers.get('content-length'))>100000)return fail('Request too large.',413)
  }
  const config=projectSettings(env)
  if(path==='/api/account'&&!write)return reply({config})
  if(!config||!env.DB)return fail('Accounts are not configured.',503)
  let identity
  try{
    identity=await verifyIdentity(request.headers.get('X-Keystone-Token'),config.projectId)
  }catch(error){
    if(error instanceof VerificationUnavailable)return fail('Keystone cannot reach the verification service. Please try again shortly.',503)
  }
  if(!identity)return fail('Could not confirm your session. Please log in again.',401)
  if(path==='/api/account'){
    const player=await enroll(env.DB,identity)
    if(player){
      const now=Math.floor(Date.now()/1000)
      await settleBattles(env.DB,now)
      await sweep(env.DB,now)
      await touch(env.DB,player,now)
    }
    return player?reply({ok:true}):fail('This holding could not be linked. Contact the game owner.',409)
  }
  const player=await linkedPlayer(env.DB,identity.subject)
  if(!player)return fail('Please log in again.',401)
  const now=Math.floor(Date.now()/1000)
  const due=await env.DB.prepare(`SELECT 1 FROM holidays WHERE ended IS NULL AND started<=?
    UNION ALL SELECT 1 FROM town_activity a WHERE seen<=? AND EXISTS(SELECT 1 FROM cities WHERE player=a.player)
    AND NOT EXISTS(SELECT 1 FROM holidays WHERE player=a.player AND ended IS NULL) LIMIT 1`).bind(now-90*86400,now-30*86400).all()
  if(due.results.length){
    await settleBattles(env.DB,now)
    await sweep(env.DB,now)
  }
  if(write||request.headers.get('X-Keystone-Active')==='1')await touch(env.DB,player,now)
  if(path==='/api/vacation'){
    if(!write)return reply({vacation:await status(env.DB,player)})
    const body=await request.json().catch(()=>null)
    const error=await vacation(env.DB,player,now,body?.action)
    return error?fail(error,409):reply({ok:true})
  }
  if(write&&await status(env.DB,player))return fail('Vacation mode is active. Return from your profile to play.',409)
  if(path==='/api/profile')return profileApi(request,env.DB,player)
  if(write&&!await canPlay(env.DB,player))return reply({error:'Choose a player name to join Keystone.',needsProfile:true},403)
  if(path==='/api/cities')return citiesApi(request,env.DB,player)
  try{return await transportApi(request,env.DB,player,undefined,path==='/api/town-hall')}
  catch(e){
    if(String(e).includes('Town on vacation'))return fail('This holding is protected by vacation mode.',409)
    throw e
  }
}
