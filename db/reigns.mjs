import {atlas} from '../shared/map.mjs'
import {goldBoostStart,goldRate,townHallName} from '../shared/buildings.mjs'
import {baseCounty,seatRole} from '../shared/routes.mjs'

// Only gold minted after the rollout is taxable. Existing balances, commerce
// proceeds, guild grants, estate production and physical inventory are exempt.
export const levyStart=1798697580
const region=new Map(atlas.provinces.map(p=>[p.name,p.region]))
export function reigns(titles){
  const history=[],byTitle=new Map(),byPlayer=new Map()
  for(const [start,seat,who] of titles){
    for(const old of [byTitle.get(seat),byPlayer.get(who)])if(old&&!old.end){
      old.end=start
      byTitle.delete(old.seat)
      byPlayer.delete(old.who)
    }
    const term={start,seat,who,end:null}
    history.push(term)
    byTitle.set(seat,term)
    byPlayer.set(who,term)
  }
  return history
}

// Only rulers need the other towns' mint histories. Do not read private
// stockpiles, trades or military records to calculate title income.
export const taxSources=`CASE WHEN instr(c.county,' · ')=0 AND EXISTS(
 SELECT 1 FROM castle_events WHERE awarded=1 AND commander=c.player)
 THEN json((SELECT json_group_array(json_array(t.place,MAX(t.founded,COALESCE(t.gold_since,0)),
  json((SELECT json_group_array(json_array(built,level)) FROM upgrades
    WHERE county=t.county AND slot=t.slot AND good='Town Hall')),
  json((SELECT json_group_array(json_array(finish,amount)) FROM civic_orders
    WHERE county=t.county AND slot=t.slot AND action='research' AND subject='Commerce')),
  json((SELECT json_group_array(json_array(started,ended)) FROM holidays WHERE county=t.county AND slot=t.slot)),t.untilTime))
  FROM (SELECT county AS place,county,slot,founded,gold_since,player,NULL AS untilTime FROM cities WHERE player<>'' AND instr(county,' · ')=0
    UNION ALL SELECT county,'retired:'||id,slot,founded,0,'',ended FROM retired_towns) t WHERE t.player<>c.player)) END`

function mint([county,start,halls,research,pauses=[],until]){
  const changes=[...halls.map(([time,n])=>({time,level:n})),...research.map(([time,n])=>({time,bonus:n}))]
  for(const [time,end] of pauses){
    changes.push({time,paused:true})
    if(end!=null)changes.push({time:end,paused:false})
  }
  if(until!=null)changes.push({time:until,paused:true})
  if(start<goldBoostStart)changes.push({time:goldBoostStart})
  let paused=false,level=1,bonus=0,rate=goldRate(1,start),at=start,gold=0
  const timeline=[{at,gold,rate}]
  for(const change of changes.sort((a,b)=>a.time-b.time)){
    const time=Math.max(start,change.time)
    gold+=(time-at)*rate/3600
    level=change.level??level
    bonus=change.bonus??bonus
    paused=change.paused??paused
    rate=paused?0:goldRate(level,time)*(1+.05*bonus)
    at=time
    timeline.push({at,gold,rate})
  }
  return {county,rateAt:t=>timeline.findLast(x=>x.at<=t)?.rate??0,amount:t=>{
    const r=timeline.findLast(x=>x.at<=t)
    return r?r.gold+(t-r.at)*r.rate/3600:0
  }}
}
export function taxes(log,now){
  const bill={Count:0,King:0,received:0,paidRate:0,receivedRate:0}
  if(now<levyStart||seatRole(log.county)||!log.titles.length)return bill
  const home=mint([log.county,Math.max(log.founded??now,log.goldSince??0),
    log.orders.filter(v=>v[6]===townHallName).map(v=>[v[5],v[7]]),
    log.civil.filter(v=>v[0]==='research'&&v[1]==='Commerce').map(v=>[v[5],v[2]]),log.breaks])
  const subjects=(log.subjects||[]).map(mint)
  for(const {seat,start,end,who} of reigns(log.titles)){
    const from=Math.max(start,levyStart),to=Math.min(now,end??now)
    if(to<from)continue
    const county=baseCounty(seat),role=seatRole(seat),rate=role==='King' ? .01 : .02
    const collecting=who===log.owner
    for(const town of collecting?subjects:[home]){
      if(role==='King'?region.get(town.county)!==region.get(county):town.county!==county)continue
      // Round once per town and reign. Both ledgers use the same interval.
      let taxable=town.amount(to)-town.amount(from)
      if(collecting)for(const [a,b] of log.breaks||[]){
        const left=Math.max(from,a),right=Math.min(to,b??to)
        if(right>left)taxable-=town.amount(right)-town.amount(left)
      }
      bill[collecting?'received':role]+=Math.floor(Math.max(0,taxable)*rate+1e-8)
      if(!end||end>now)bill[collecting?'receivedRate':'paidRate']+=town.rateAt(now)*rate
    }
  }
  return bill
}
