import {seatRole,baseCounty} from '../shared/routes.mjs'
const respond=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store'}})
const fail=(error,status=400)=>respond({error},status)
const maxBytes=96000
// A small, square JPEG, re-encoded by the portrait editor. Accept baseline
// or progressive JPEG, validate dimensions before exposing it to players.
export function validPortrait(data){
  if(typeof data!=='string'||data.length>88000||!/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(data))return false
  let raw
  try{raw=atob(data.slice(23))}catch{return false}
  const byte=i=>raw.charCodeAt(i),word=i=>byte(i)*256+byte(i+1)
  if(raw.length>65536||word(0)!==0xffd8||word(raw.length-2)!==0xffd9)return false
  let frame=false
  for(let i=2;i+4<raw.length;){
    if(byte(i)!==255)return false
    const marker=byte(i+1),length=word(i+2)
    if(length<2||i+length+2>raw.length)return false
    if(marker===0xc0||marker===0xc2){
      if(frame||length<11||byte(i+4)!==8||word(i+5)!==192||word(i+7)!==192)return false
      frame=true
    }else if(marker===0xda)return frame&&length>=8&&i+length+4<raw.length
    else if(![0xe0,0xdb,0xc4,0xdd,0xee,0xe2].includes(marker))return false
    i+=length+2
  }
  return false
}
async function payload(request){
  const reader=request.body?.getReader()
  if(!reader||Number(request.headers.get('content-length'))>maxBytes)return null
  const decoder=new TextDecoder()
  let size=0,text=''
  while(true){
    const {done,value}=await reader.read()
    if(done)break
    size+=value.length
    if(size>maxBytes){await reader.cancel();return null}
    text+=decoder.decode(value,{stream:true})
  }
  return JSON.parse(text+decoder.decode())
}

export async function canPlay(db,player){
  if(!player)return false
  const {results}=await db.prepare('SELECT 1 FROM profiles WHERE player=? UNION ALL SELECT 1 FROM cities WHERE player=? LIMIT 1').bind(player,player).all()
  return results.length>0
}
export async function profileApi(request,db,player,now=Math.floor(Date.now()/1000)){
  if(!player)return fail('Log in to view player profiles.',401)
  if(!db)return fail('Profiles are unavailable.',503)
  const params=new URL(request.url).searchParams
  if(request.method==='POST'){
    if(params.has('home'))return fail('Only your own profile can be changed.',403)
    if(request.headers.get('sec-fetch-site')==='cross-site'||request.headers.get('content-type')?.split(';')[0].trim()!=='application/json')return fail('Invalid request.',403)
    const body=await payload(request).catch(()=>null)
    if(!body||typeof body.name!=='string'||typeof body.bio!=='string')return fail('Enter your name and optional biography.')
    const name=body.name.normalize('NFKC').trim().replace(/ +/g,' '),bio=body.bio.trim()
    if(!/^[\p{L}\p{N}][\p{L}\p{N}'’ _-]{2,23}$/u.test(name))return fail('Choose 3–24 letters, numbers, spaces, apostrophes, underscores or hyphens.')
    const handle=name.toLowerCase().replaceAll('’',"'")
    if(['admin','administrator','system','moderator','keystone','realm','world chat'].includes(handle))return fail('That name is reserved.')
    if(bio.length>240||/[\u0000-\u0009\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(bio))return fail('Keep your biography within 240 plain text characters.')
    if(body.portrait!==null&&!validPortrait(body.portrait))return fail('Choose a valid portrait and try again.')
    const rev=crypto.randomUUID()
    const write=body.revision===null?
      db.prepare('INSERT OR IGNORE INTO profiles(player,name,handle,bio,portrait,revision,joined) VALUES(?,?,?,?,?,?,?)')
        .bind(player,name,handle,bio,body.portrait,rev,now):
      db.prepare('UPDATE OR IGNORE profiles SET name=?,handle=?,bio=?,portrait=?,revision=? WHERE player=? AND revision=?')
        .bind(name,handle,bio,body.portrait,rev,player,typeof body.revision==='string'?body.revision:'')
    const result=await write.run()
    if(!result.meta.changes){
      const {results}=await db.prepare('SELECT 1 FROM profiles WHERE handle=? AND player<>?').bind(handle,player).all()
      return fail(results.length?'That player name is already taken.':'Your profile changed. Reopen it before saving.',409)
    }
  }else if(request.method!=='GET')return fail('Unsupported request.',405)

  // Resolve a public address to a player only on the server.
  let subject=player
  if(params.has('home')){
    const home=params.get('home')
    const {results:[c]}=await db.prepare("SELECT player FROM cities WHERE player<>'' AND county||'/'||slot=?").bind(home).all()
    if(!c)return fail('Holding not found.',404)
    subject=c.player
  }
  const [profile,sites,membership]=await db.batch([
    db.prepare('SELECT name,bio,portrait,joined,revision FROM profiles WHERE player=?').bind(subject),
    db.prepare("SELECT county,slot,name,founded FROM cities WHERE player=? ORDER BY instr(county,' · ')>0,founded,rowid").bind(subject),
    db.prepare('SELECT name FROM guild_members WHERE player=?').bind(subject)
  ])
  const mine=subject===player,p=profile.results[0],home=sites.results[0]
  const titles=sites.results.filter(c=>seatRole(c.county)).map(c=>({role:seatRole(c.county),county:baseCounty(c.county)}))
  return respond({mine,registered:!!p,name:p?.name??'',bio:p?.bio??'',portrait:p?.portrait??null,
    ...(mine?{revision:p?.revision??null}:{}),joined:home?.founded??p?.joined??null,
    home:home?{key:home.county+'/'+home.slot,name:home.name,county:home.county}:null,
    titles,holdings:sites.results.length,guild:membership.results[0]?.name??null})
}
