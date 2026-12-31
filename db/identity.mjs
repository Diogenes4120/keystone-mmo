import {importX509,jwtVerify} from 'jose'

const url='https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com'
export class VerificationUnavailable extends Error {}
let keys=new Map(),expires=0,downloaded=0
async function signingKey({alg,kid}){
  if(alg!=='RS256'||typeof kid!=='string'||!kid||kid.length>128)throw Error('Invalid header')
  const now=Date.now()
  if(now>=expires||(!keys.has(kid)&&now-downloaded>60000)){
    let ttl
    try{
      // Worker runtimes may reject redirect: 'error' before sending the request.
      // Never follow a redirect when retrieving Google's verification keys.
      const result=await fetch(url,{redirect:'manual',signal:AbortSignal.timeout(8000)})
      if(result.status!==200)throw Error('Unexpected signing key response')
      const certs=await result.json()
      if(!Object.keys(certs).length)throw Error('Missing signing keys')
      ttl=Number(result.headers.get('cache-control')?.match(/max-age=(\d+)/)?.[1]||300)
      ttl=Math.max(0,ttl-Number(result.headers.get('age')||0))
      keys=new Map(await Promise.all(Object.entries(certs).map(async ([id,cert])=>[id,await importX509(cert,'RS256')])))
    }catch(cause){
      throw new VerificationUnavailable('Could not load Firebase keys',{cause})
    }
    downloaded=now
    expires=now+ttl*1000
  }
  if(!keys.has(kid))throw Error('Unknown signing key')
  return keys.get(kid)
}

export function projectSettings(env){
  const projectId=env.FIREBASE_PROJECT_ID?.trim(),apiKey=env.FIREBASE_WEB_API_KEY?.trim()
  if(!/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(projectId||'')||!/^AIza[\w-]{35}$/.test(apiKey||''))return null
  return {projectId,apiKey,authDomain:projectId+'.firebaseapp.com'}
}
export async function verifyIdentity(token,projectId,key=signingKey){
  if(!projectId||!token||token.length>8192)return null
  const {payload:p,protectedHeader:h}=await jwtVerify(token,key,{
    issuer:'https://securetoken.google.com/'+projectId,audience:projectId,
    algorithms:['RS256'],requiredClaims:['sub','iat','auth_time','exp','email','email_verified']
  })
  const now=Math.floor(Date.now()/1000)
  if(!h.kid||p.aud!==projectId||typeof p.sub!=='string'||!p.sub||p.sub.length>128||
    !Number.isSafeInteger(p.iat)||p.iat>now||!Number.isSafeInteger(p.auth_time)||p.auth_time>now||
    p.firebase?.sign_in_provider!=='password'||p.firebase?.tenant||
    p.email_verified!==true||typeof p.email!=='string'||!p.email)return null
  return {subject:projectId+':'+p.sub,email:p.email.toLowerCase()}
}

export async function linkedPlayer(db,subject){
  const row=await db.prepare('SELECT player FROM player_logins WHERE subject=?').bind(subject).all()
  return row.results[0]?.player
}
export async function emailKey(address){
  const raw=new TextEncoder().encode(address.trim().toLowerCase())
  const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',raw))
  return Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('')
}
// Only call with the result of verifyIdentity. A signed, verified email can
// redeem a pre-existing claim, never a county or player supplied by the client.
export async function enroll(db,identity){
  const linked=await linkedPlayer(db,identity.subject)
  if(linked)return linked
  const key=await emailKey(identity.email)
  const sql=`INSERT OR IGNORE INTO player_logins (subject,player)
    SELECT ?,c.player FROM mayor_claims m JOIN cities c ON c.player=m.player
      AND c.county=m.county AND c.slot=m.slot AND c.founded=m.founded
    WHERE m.email_key=?
    UNION ALL SELECT ?,? WHERE NOT EXISTS (SELECT 1 FROM mayor_claims WHERE email_key=?)`
  await db.prepare(sql).bind(identity.subject,key,identity.subject,'email-'+crypto.randomUUID(),key).run()
  return linkedPlayer(db,identity.subject)
}
