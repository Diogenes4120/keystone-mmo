import {sweep} from '../db/vacation.mjs'
import {settleBattles} from '../db/battles.mjs'
import {createServer} from 'node:http'
import {mkdirSync} from 'node:fs'
import {readFile} from 'node:fs/promises'
import {resolve,extname,sep} from 'node:path'
import {fileURLToPath} from 'node:url'
import {openGame} from './database.mjs'
import {api} from './api.mjs'

const root=fileURLToPath(new URL('../public/',import.meta.url))
const port=Number(process.env.PORT||3000)
const origin=new URL(process.env.PUBLIC_URL||'http://localhost:'+port).origin
const folder=process.env.DATA_DIR||'./data'
mkdirSync(folder,{recursive:true})
const DB=openGame(resolve(folder,'keystone.sqlite'))
const types={'.css':'text/css','.js':'text/javascript','.html':'text/html','.txt':'text/plain','.svg':'image/svg+xml','.webp':'image/webp','.woff2':'font/woff2'}
const server=createServer(async(req,res)=>{
  res.setHeader('X-Content-Type-Options','nosniff')
  res.setHeader('Referrer-Policy','strict-origin-when-cross-origin')
  res.setHeader('X-Frame-Options','DENY')
  const end=(status,message)=>{res.statusCode=status;res.end(message)}
  try{
    const url=new URL(req.url,origin)
    if(url.origin!==origin)return end(400,'Invalid request')
    if(url.pathname.startsWith('/api/')){
      let length=0
      const chunks=[]
      for await(const part of req){
        length+=part.length
        if(length>100000)return end(413,'Request too large')
        chunks.push(part)
      }
      const request=new Request(url,{method:req.method,headers:req.headers,body:length?Buffer.concat(chunks):undefined})
      const result=await api(request,{DB,FIREBASE_PROJECT_ID:process.env.FIREBASE_PROJECT_ID,FIREBASE_WEB_API_KEY:process.env.FIREBASE_WEB_API_KEY})
      res.writeHead(result.status,Object.fromEntries(result.headers))
      res.end(Buffer.from(await result.arrayBuffer()))
      return
    }
    if(!['HEAD','GET'].includes(req.method))return end(405,'Method not allowed')
    const path=resolve(root,url.pathname==='/'?'index.html':decodeURIComponent(url.pathname.slice(1)))
    const mime=types[extname(path)]
    if(!path.startsWith(root)||!mime||path.includes('\0')||path.split(sep).some(s=>s.startsWith('.')))return end(404,'Not found')
    const file=await readFile(path)
    res.writeHead(200,{'Content-Type':mime,'Cache-Control':'no-cache'})
    res.end(req.method==='GET'?file:undefined)
  }catch(e){
    if(e.code==='ENOENT')return end(404,'Not found')
    end(500,'Could not process the request')
  }
})
setInterval(async()=>{
  try{
    const now=Math.floor(Date.now()/1000)
    await settleBattles(DB,now)
    await sweep(DB,now)
  }catch(error){console.error("Town cleanup failed",error)}
},3600000).unref()
server.listen(port,()=>console.log('Keystone listening on port '+port))
for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>server.close(()=>DB.close()))
