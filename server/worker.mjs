import {sweep} from '../db/vacation.mjs'
import {settleBattles} from '../db/battles.mjs'
import {api} from './api.mjs'
export default {
  async scheduled(event,env){
    const now=Math.floor(Date.now()/1000)
    await settleBattles(env.DB,now)
    await sweep(env.DB,now)
  },
  async fetch(request,env){
    if(!new URL(request.url).pathname.startsWith('/api/'))return env.ASSETS.fetch(request)
    try{return await api(request,env)}
    catch{return Response.json({error:'Unable to process this request.'},{status:500,headers:{'Cache-Control':'no-store'}})}
  }
}
