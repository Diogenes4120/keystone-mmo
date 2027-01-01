// Estates are independent cities with their own ledger on the same province.
export const estateKey=(county,role)=>county+' · '+role
export const baseCounty=key=>typeof key==='string'?key.split(' · ')[0]:key
export const seatRole=key=>key?.split(' · ')[1]||''
// Only a player's original regular city determines which seats they may lead a siege against.
export const titleWait=24*60*60
export function titleRestriction(world,home,holding,king=false,age=Infinity){
  const role=seatRole(holding)
  if(!role)return ''
  const county=baseCounty(holding)
  const capital=world.provinces.find(p=>p.name===home)
  const target=world.provinces.find(p=>p.name===county)
  if(!target||!capital)return 'Found a main city before challenging a ruler.'
  if(age<titleWait)return 'Title challenges unlock 24 hours after you found your city.'
  if(role==='Count'&&king)return 'A reigning King cannot claim a Count seat.'
  if(role==='Count')return home===county?'':'Your main city must be in '+county+' County to become Count.'
  const region=['Western','Central','Eastern'][target.region]
  return capital.region===target.region?'':'Your main city must be in the '+region+' region to become King.'
}
export const titleBonus=role=>role==='King'?0.05:role==='Count'?0.025:0
export function cityProvinces(world){
  const table=new Map(),seats=regionalStandings(world)
  for(const p of world.provinces){
    table.set(p.name,p)
    for(const role of seats.get(p.name).rank===1?['Count','King']:['Count']){
      const name=estateKey(p.name,role)
      table.set(name,{...p,name,seat:role})
    }
  }
  return table
}
export const estateName=role=>role==='King'?'Royal Palace':'Count’s Estate'

const freightVehicles={wagon:{name:'Wagon',capacity:25,speed:2},caravel:{name:'Caravel',capacity:100,speed:5}}

// Edges from the displayed polygons define the entire road and coast network.
export function createTravel(world){
  const ring = d=>d.slice(1,-1).split(' ').map(t=>t.split(',').map(Number))
  const key = (a,b)=>[a.join(','),b.join(',')].sort().join(':')
  const distance = (a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])
  const mid = (a,b)=>[(a[0]+b[0])/2,(a[1]+b[1])/2]
  const centers=new Map(), roads=new Map(), edges=new Map(), ports=new Map()
  const coast=ring(world.perimeter), shore=[0]
  for(const p of world.provinces){
    centers.set(p.name,[p.x,p.y])
    roads.set(p.name,new Set())
    const points=ring(p.d)
    for(let i=1;i<points.length;i++){
      const k=key(points[i-1],points[i])
      const neighbor=edges.get(k)
      if(neighbor){
        roads.get(p.name).add(neighbor)
        roads.get(neighbor).add(p.name)
      } else edges.set(k,p.name)
    }
  }
  for(let i=1;i<coast.length;i++){
    const a=coast[i-1], b=coast[i], length=distance(a,b)
    const county=edges.get(key(a,b))
    if(!county) throw Error('Missing coastline')
    shore.push(shore[i-1]+length)
    if(!ports.has(county)||ports.get(county).length<length){
      ports.set(county,{i,length,at:shore[i-1]+length/2,point:mid(a,b)})
    }
  }
  const isCoastal=name=>ports.has(baseCounty(name))
  const vehicles=freightVehicles
  function bySea(from,to){
    const a=ports.get(from),b=ports.get(to)
    if(!a||!b)return null
    const [p,q]=a.at<b.at?[a,b]:[b,a]
    const path=q.at-p.at<=shore.at(-1)/2 ? coast.slice(p.i,q.i) :
      [...coast.slice(q.i),...coast.slice(1,p.i)].reverse()
    const points=[p.point,...path,q.point]
    return p===a?points:points.reverse()
  }
  const cache=new Map()
  function byLand(from,to){
    if(!cache.has(from)){
      const open=new Set(centers.keys()), costs=new Map([[from,0]]), prev=new Map()
      while(open.size){
        let current, lowest=Infinity
        for(const c of open)if(costs.get(c)<lowest){current=c;lowest=costs.get(c)}
        if(!current)break
        open.delete(current)
        for(const n of roads.get(current)){
          const value=lowest+distance(centers.get(current),centers.get(n))
          if(value<(costs.get(n)??Infinity)){costs.set(n,value);prev.set(n,current)}
        }
      }
      cache.set(from,prev)
    }
    const result=[centers.get(to)]
    while(to!==from){
      to=cache.get(from).get(to)
      if(!to)return null
      result.unshift(centers.get(to))
    }
    return result
  }
  function route(from,to,mode,landBonus=0){
    const local=from!==to&&baseCounty(from)===baseCounty(to)
    from=baseCounty(from)
    to=baseCounty(to)
    if(typeof mode!=='string'||!Object.hasOwn(vehicles,mode)||(from===to&&!(local&&mode==='wagon'))||!centers.has(from)||!centers.has(to))return null
    const points=local?[centers.get(from),centers.get(to)]:mode==='caravel'?bySea(from,to):byLand(from,to)
    if(!points)return null
    const length=local?40:points.slice(1).reduce((sum,p,i)=>sum+distance(p,points[i]),0)
    const boost=isCoastal(from)===(mode==='caravel')
    const speed=vehicles[mode].speed*(boost?1.1:1)*(mode==='wagon'?1+landBonus:1)
    return {points,length,boost,speed,seconds:Math.ceil(length/speed)}
  }
  return {route,isCoastal,vehicles,neighbors:name=>[...roads.get(name)]}
}

export const freightGoods=['Iron','Lumber','Fish','Coal','Stone','Clay','Grain','Wool']
// All clients generate the same landmark positions from the county name.
export function countyRandom(name){
  let state=73
  for(const char of name)state=(Math.imul(state,31)+char.charCodeAt(0))>>>0
  return ()=>((state=(Math.imul(1664525,state)+1013904223)>>>0)/4294967296)
}

// Independent local yields in tenths. Apply the 50% specialty after the
// variation so the specialty always leads, even at the lowest possible roll.
export function hourlyRates(p){
  const draw=countyRandom(baseCounty(p.name)+' harvest')
  return freightGoods.map((_,i)=>(85+Math.floor(draw()*31))*(p.region===i?3:2)/20)
}

export function regionalStandings(world){
  const result=new Map()
  for(let region=0;region<3;region++){
    const rows=world.provinces.filter(p=>p.region===region).map(p=>({
      name:p.name,total:Math.round(hourlyRates(p).reduce((n,v)=>n+v,0)*100)/100
    })).sort((a,b)=>b.total-a.total||a.name.localeCompare(b.name,'en'))
    rows.forEach(({name,total},i)=>result.set(name,{total,rank:i+1,king:rows[0].name}))
  }
  return result
}

// Market convoys commit equal carrying capacity on both sides.
export const convoySize=(vehicle,amount)=>Math.ceil(amount/freightVehicles[vehicle].capacity)
export function marketRoute(net,from,to,vehicle,sellerBonus=0,buyerBonus=0){
  if(vehicle==='wagon'&&baseCounty(from)===baseCounty(to)){
    const local=name=>40/(net.vehicles.wagon.speed*(net.isCoastal(name)?1:1.1))
    return Math.ceil(Math.max(local(from)/(1+sellerBonus),local(to)/(1+buyerBonus)))
  }
  const a=net.route(from,to,vehicle,sellerBonus),b=net.route(to,from,vehicle,buyerBonus)
  return a&&b?Math.max(a.seconds,b.seconds):0
}

// A lot has one price, route and reservation. Keep the original single-good
// representation and encode only mixed loads, in a stable resource order.
export function packCargo(body){
  const {cargo,good,amount}=body
  if(cargo===undefined){
    if(!freightGoods.includes(good)||!Number.isSafeInteger(amount)||amount<1||amount>1000000)return null
    return {good,amount,items:[{name:good,amount}]}
  }
  if(!cargo||typeof cargo!=='object'||Array.isArray(cargo)||good!==undefined||amount!==undefined)return null
  const items=[]
  let total=0
  for(const name of freightGoods){
    if(!Object.hasOwn(cargo,name))continue
    const n=cargo[name]
    if(!Number.isSafeInteger(n)||n<1||n>1000000)return null
    total+=n
    items.push({name,amount:n})
  }
  if(!total||total>1000000||items.length!==Object.keys(cargo).length)return null
  const packed=items.length===1?items[0].name:JSON.stringify(Object.fromEntries(items.map(i=>[i.name,i.amount])))
  return {good:packed,amount:total,items}
}

// Only the main city and its owner's local Count seat share a county summary.
export function localPair(cities,key){
  const county=baseCounty(key)
  if(!cities||!county||seatRole(key)==='King')return null
  const city=cities.find(c=>c.mine&&c.county===county)
  const count=cities.find(c=>c.mine&&c.county===estateKey(county,'Count'))
  return city&&count?{city,count}:null
}
