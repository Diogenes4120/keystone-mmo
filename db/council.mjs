import {reigns} from './reigns.mjs'
import {workerLimit,researchFields,researchPrice,researchLimit,troopTypes} from '../shared/buildings.mjs'
import {baseCounty,seatRole,freightGoods} from '../shared/routes.mjs'
import {balancesFor,versionGuard} from './storage.mjs'
import {atlas} from '../shared/map.mjs'
import {fights,stolen} from './convoy-sql.mjs'

const key=c=>c.county+'/'+c.slot
const roster=`SELECT c.player,c.county,c.slot,c.name,p.name AS displayName,g.code,g.name AS guildName,
 max(c.protected_until) OVER (PARTITION BY c.player) AS shield,
 g.rowid=(SELECT min(h.rowid) FROM guild_members h WHERE h.code=g.code) AS treasurer
 FROM cities c LEFT JOIN profiles p ON p.player=c.player LEFT JOIN guild_members g ON g.player=c.player
 WHERE c.player<>'' ORDER BY instr(c.county,' · ')>0,c.founded,c.rowid`
const trades=`FROM shipments s JOIN market_offers m ON s.id='m:'||m.id`
const bank=`FROM civic_orders WHERE action IN ('deposit','grant') AND subject=`
const status=(r,now)=>!r||r.expires&&r.expires<=now?'neutral':r.status
export async function communityData(db,player,now,cities){
  const reads=await db.batch([
    db.prepare(roster).bind(),
    db.prepare('SELECT returned,prize,commander FROM castle_events WHERE awarded=1 AND returned<=? ORDER BY returned,rowid').bind(now),
    db.prepare('SELECT * FROM relations WHERE first=? OR second=?').bind(player,player),
    db.prepare(`SELECT * FROM mail WHERE sender=? AND recipient IS NOT NULL OR recipient=?
      OR guild=(SELECT code FROM guild_members WHERE player=?) ORDER BY sent DESC,rowid DESC LIMIT 200`).bind(player,player,player),
    db.prepare(`SELECT county,slot,started,actor,gold,note,
     sum(gold) OVER () AS balance ${bank}(SELECT code FROM guild_members WHERE player=?)
     ORDER BY started DESC,rowid DESC LIMIT 30`).bind(player),
    db.prepare(`SELECT s.good,s.amount,m.price,s.arrival,${stolen} AS stolen,
      s.merchant=? AS sale,s.customer=? AS purchase ${trades} LEFT JOIN ${fights} f ON f.shipment=s.id
      WHERE s.arrival<=? ORDER BY s.arrival DESC,s.rowid DESC LIMIT 100`).bind(player,player,now),
    db.prepare(`SELECT CASE WHEN substr(s.good,1,1)='{' THEN 'Mixed lots' ELSE s.good END AS good,sum(s.amount) AS volume,sum(m.price) AS value,
      sum(CASE WHEN s.merchant=? THEN m.price ELSE 0 END) AS sales,
      sum(CASE WHEN s.customer=? THEN m.price ELSE 0 END) AS purchases
      ${trades} WHERE s.arrival<=? GROUP BY 1`).bind(player,player,now),
    // Keep announcements available even during busy conversations.
    db.prepare(`SELECT * FROM (
      SELECT seq,actor,kind,body,sent FROM realm_feed WHERE kind='chat' ORDER BY seq DESC LIMIT 80
    ) UNION ALL SELECT * FROM (
      SELECT seq,actor,kind,body,sent FROM realm_feed WHERE kind IN ('welcome','title') ORDER BY seq DESC LIMIT 40
    ) ORDER BY seq`).bind()
  ])
  const [rows,awards,pacts,letters,ledger,history,prices,feed]=reads.map(r=>r.results)
  // The first ordinary holding is the player's public address. Never return
  // the authentication identifier, guild invite code or another inbox.
  const people=new Map(),homes=new Map(),mine=rows.find(c=>c.player===player)
  for(const c of rows){
    if(!people.has(c.player)){
      const r=pacts.find(r=>r.first===c.player||r.second===c.player)
      people.set(c.player,{key:key(c),name:c.displayName||c.name,displayName:c.displayName,cityName:c.name,county:c.county,mine:c.player===player,
        guildmate:!!mine?.code&&mine.code===c.code,shield:c.shield>now?c.shield:0,
        status:c.player===player?'self':status(r,now),expires:r?.expires>now?r.expires:null,
        proposal:r?.proposal,outgoing:r?.proposer===player})
    }
    homes.set(key(c),people.get(c.player))
  }
  for(const city of cities){
    const p=homes.get(key(city))
    if(p)Object.assign(city,{contact:p.key,displayName:p.displayName,protectedUntil:p.shield,relation:p.status})
  }
  const world=feed.map(({seq,actor,kind,body,sent})=>{
    const from=people.get(actor)?.key
    if(kind==='chat')return {seq,from,kind,body,sent}
    const county=baseCounty(body)
    if(kind==='welcome')return {seq,from,kind,county,sent}
    const region=atlas.provinces.find(p=>p.name===county)?.region
    return {seq,from,kind,county,role:seatRole(body),region:['Western','Central','Eastern'][region],sent}
  })
  const guilds=new Map(rows.map(r=>[r.player,r.guildName]))
  const rulers=reigns(awards.map(r=>[r.returned,r.prize,r.commander])).reverse().map(({who,seat,start,end})=>({
    seat,start,end,name:people.get(who)?.name||'Former mayor',guild:end?null:guilds.get(who)||null
  }))
  return {world,rulers,people:[...people.values()],shield:people.get(player)?.shield||0,treasurer:!!mine?.treasurer,
    mail:letters.map(l=>({from:people.get(l.sender)?.key,to:people.get(l.recipient)?.key,
      guild:!!l.guild,body:l.message,sent:l.sent,unread:l.recipient===player&&!l.opened})),
    bank:ledger[0]?.balance||0,ledger:ledger.map(l=>({city:l.county,gold:l.gold,at:l.started,note:l.note,by:people.get(l.actor)?.name})),
    history:history.map(h=>h.purchase?h:{...h,stolen:0}),prices}
}
const err=error=>({error})
const clean=(s,n)=>typeof s==='string'&&s.trim().length<=n&&!/[\u0000-\u0008\u000b-\u001f\u007f]/.test(s)?s.trim():''
async function diplomacy(db,player,other,order,now){
  const [a,b]=[player,other].sort()
  const {results:[r]}=await db.prepare('SELECT * FROM relations WHERE first=? AND second=?').bind(a,b).all()
  let state=status(r,now),proposal=r?.proposal||null,proposer=r?.proposer||null,expires=state==='neutral'?null:r?.expires
  const bad=err('That diplomatic action is unavailable.')
  if(order==='war'){
    if(state!=='neutral')return bad
    const check=await db.prepare(`SELECT 1 FROM cities c WHERE c.player IN (?,?) AND protected_until>?
      UNION SELECT 1 FROM guild_members g JOIN guild_members h ON h.code=g.code WHERE g.player=? AND h.player=?`)
      .bind(a,b,now,a,b).all()
    if(check.results.length)return err('You cannot declare war on a guildmate or while either side has beginner protection.')
    state='war'
  }else if(order==='end'&&state==='alliance'){
    state='truce';expires=now+86400
  }else if(order==='accept'&&proposal&&proposer===other){
    state=proposal==='peace'?'truce':proposal
    expires=state==='truce'?now+86400:state==='nap'?now+259200:null
  }else if(order==='decline'&&proposal&&proposer===other||order==='cancel'&&proposer===player){
    // Leave the standing relationship intact.
  }else if(!proposal&&(state==='neutral'&&['alliance','nap'].includes(order)||state==='war'&&order==='peace')){
    proposer=player;proposal=order
  }else return bad
  if(!['alliance','nap','peace'].includes(order))proposer=proposal=null
  return {statement:db.prepare(`INSERT INTO relations(first,second,status,proposal,proposer,expires,changed,revision)
    VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(first,second) DO UPDATE SET status=excluded.status,
    proposal=excluded.proposal,proposer=excluded.proposer,expires=excluded.expires,changed=excluded.changed,
    revision=excluded.revision WHERE relations.revision=?`).bind(a,b,state,proposal,proposer,expires,now,crypto.randomUUID(),r?.revision??'')}
}
export async function councilAction(db,player,body,now){
  const {council:action,id,county,contact}=body
  if(action==='release')return {statement:db.prepare('UPDATE cities SET protected_until=0 WHERE player=? AND protected_until>?').bind(player,now)}
  if(typeof id!=='string'||!/^[\da-f-]{36}$/i.test(id))return err('Invalid order.')
  if(action==='world'){
    const message=clean(body.message,500)
    if(!message||/[\u202a-\u202e\u2066-\u2069]/u.test(message))return err('Enter a message of up to 500 characters.')
    return {statement:db.prepare(`INSERT OR IGNORE INTO realm_feed(source,actor,kind,body,sent)
      SELECT 'chat:'||?,?,'chat',?,?
      WHERE EXISTS(SELECT 1 FROM cities WHERE player=? AND instr(county,' · ')=0)
      AND NOT EXISTS(SELECT 1 FROM realm_feed WHERE actor=? AND kind='chat' AND sent>?)`)
      .bind(id,player,message,now,player,player,now-2),
      conflict:'Found a city to chat and wait two seconds between messages.'}
  }
  if(['letter','chat','diplomacy','read'].includes(action)){
    const {results:rows}=await db.prepare(roster).bind().all()
    const me=rows.find(c=>c.player===player),other=rows.find(c=>key(c)===contact)?.player
    if(!me)return err('Found a city first.')
    if(action!=='chat'&&(!other||other===player))return err('Select another player.')
    if(action==='diplomacy')return diplomacy(db,player,other,body.order,now)
    if(action==='read')return {statement:db.prepare('UPDATE mail SET opened=? WHERE sender=? AND recipient=? AND opened IS NULL').bind(now,other,player)}
    const message=clean(body.message,500)
    if(!message)return err('Enter a message of up to 500 characters.')
    if(action==='chat')return {statement:db.prepare(`INSERT OR IGNORE INTO mail(id,sender,guild,message,sent)
      SELECT ?,player,code,?,? FROM guild_members WHERE player=? AND code=?`).bind(id,message,now,player,me.code)}
    return {statement:db.prepare('INSERT OR IGNORE INTO mail(id,sender,recipient,message,sent) VALUES(?,?,?,?,?)').bind(id,player,other,message,now)}
  }
  if(typeof county!=='string')return err('Select a city.')
  let {amount,subject}=body
  if(action==='grant'||action==='deposit'){
    const give=action==='grant',note=clean(body.note,80)
    if(!Number.isSafeInteger(amount)||amount<1||amount>1e9||!note)return err('Enter a positive Gold amount and a purpose of up to 80 characters.')
    const [state]=give?[]:await balancesFor(db,player,county,now)
    if(!give&&(!state||state.treasury.balance<amount))return err('Not enough Gold in this city.')
    if(give&&!Number.isInteger(body.slot))return err('Select a guild holding.')
    const query=`INSERT OR IGNORE INTO civic_orders
      SELECT ?,c.county,c.slot,?,g.code,?,?,?,?,g.player,? FROM guild_members g
      JOIN guild_members recipient ON recipient.code=g.code JOIN cities c ON c.player=recipient.player
      WHERE g.player=? AND c.county=? AND c.slot=? AND ${give?
      `g.rowid=(SELECT min(rowid) FROM guild_members WHERE code=g.code) AND (SELECT sum(gold) ${bank}g.code)>=?`:
      `c.player=g.player AND ${versionGuard('c')}`}`
    return {statement:db.prepare(query).bind(id,action,amount,give?-amount:amount,now,now,note,player,county,give?body.slot:state.slot,give?amount:state.version),
      conflict:'Check guild membership, treasurer permission and available Gold.'}
  }
  const [state]=await balancesFor(db,player,county,now)
  if(!state||typeof subject!=='string')return err('Choose your city and an activity.')
  const {civic,treasury}=state
  let gold=0,finish=now
  if(action==='workers'){
    if(!freightGoods.includes(subject)||!Number.isInteger(amount)||amount<0||amount>workerLimit||
       amount>civic.free+civic.workers[subject]||amount===civic.workers[subject])return err('Assign up to '+workerLimit+' extra workers per resource using available population.')
  }else if(action==='research'){
    if(subject==='Naval'&&!state.castle.shipCapacity)return err('Naval research is available in coastal cities.')
    if(!Object.hasOwn(researchFields,subject)||civic.studying||civic.research[subject]>=5||
        Object.values(civic.research).reduce((a,b)=>a+b,0)>=researchLimit(treasury.level))return err('Check available research ranks and the Academy queue.')
    amount=civic.research[subject]+1
    const price=researchPrice(amount-1)
    gold=price.gold;finish+=price.seconds
  }else if(action==='heal'){
    if(!Object.hasOwn(troopTypes,subject)||civic.treating||!Number.isInteger(amount)||amount<1||
       amount>civic.free||amount>(civic.wounded[subject]||0))return err('Check wounded troops, free population and the treatment queue.')
    gold=amount;finish+=30*amount
  }else return err('Choose an activity.')
  if(treasury.balance<gold)return err('Not enough Gold.')
  return {statement:db.prepare(`INSERT OR IGNORE INTO civic_orders SELECT ?,c.county,c.slot,?,?,?,?,?,?,c.player,''
    FROM cities c WHERE c.player=? AND c.county=? AND ${versionGuard('c')}`)
    .bind(id,action,subject,amount,gold,now,finish,player,county,state.version)}
}
