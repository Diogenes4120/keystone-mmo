import {api} from './api.mjs'
export default {
  async fetch(request,env){
    if(!new URL(request.url).pathname.startsWith('/api/'))return env.ASSETS.fetch(request)
    try{return await api(request,env)}
    catch{return Response.json({error:'Unable to process this request.'},{status:500,headers:{'Cache-Control':'no-store'}})}
  }
}
