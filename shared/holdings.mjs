import {countyRandom,regionalStandings} from './routes.mjs'
export function countyLayout(world,net,province){
  const rng=countyRandom(province.name)
  const slots=[1,2,3,4,5]
  const standing=regionalStandings(world).get(province.name)
  const royal=standing.king===province.name
  // Keep the middle lane clear for the signs on the county border.
  // Every pattern has five city sites. The last pair is the Count's seat.
  const patterns=[
    [[17,22],[50,22],[83,22],[30,74],[70,74],[47,48]],
    [[23,22],[77,22],[18,74],[50,74],[82,74],[53,48]],
    [[21,22],[72,22],[37,48],[27,74],[78,74],[63,48]],
    [[28,22],[79,22],[63,48],[22,74],[73,74],[37,48]],
    [[21,22],[50,22],[79,22],[21,74],[68,74],[57,48]],
    [[31,22],[75,22],[21,74],[50,74],[79,74],[43,48]],
  ]
  const assigned=new Map()
  for(const q of world.provinces){
    const nearby=new Set(net.neighbors(q.name).map(n=>assigned.get(n)))
    const options=patterns.filter(shape=>!nearby.has(shape))
    const pool=options.length?options:patterns
    assigned.set(q.name,pool[Math.floor(countyRandom(q.name+' plots')()*pool.length)])
    if(q.name===province.name)break
  }
  const pattern=royal?[[18,22],[82,22],[18,74],[50,74],[82,74],[50,22]]:assigned.get(province.name)
  const estates=[{role:'Count',x:pattern[5][0],y:pattern[5][1]}]
  if(royal)estates.push({role:'King',x:50,y:48})
  const sites=pattern.slice(0,5).map(([x,y])=>({
    x:x+(rng()-.5)*(y===48?2:6),y:y+(rng()-.5)*2.6,
    slot:slots.splice(Math.floor(rng()*slots.length),1)[0]
  }))
  // A randomized spanning tree keeps every site reachable without forcing
  // the same central crossroads into all 67 counties.
  const plots=[...sites,...estates]
  const branches=[],connected=[plots[0]],remaining=plots.slice(1)
  while(remaining.length){
    const options=connected.flatMap(a=>remaining.map(b=>({
      a,b,cost:Math.hypot(a.x-b.x,a.y-b.y)*(.75+rng()*.5)
    })))
    const {a,b}=options.sort((u,v)=>u.cost-v.cost)[0]
    branches.push([a,b])
    connected.push(b)
    remaining.splice(remaining.indexOf(b),1)
  }
  const gates=[[16,5],[50,5],[84,5],[98,43],[98,56],[84,95],[50,95],[16,95],[2,56],[2,43]]
  const neighbors=net.neighbors(province.name).map(name=>world.provinces.find(q=>q.name===name))
  // Place each road sign close to its bearing on the world map, with one
  // fixed space per label so even the busiest borders fit on small screens.
  const roads=neighbors.map(q=>{
    const dx=q.x-province.x,dy=q.y-province.y
    const angle=([x,y])=>((x-50)*dx+(y-50)*dy)/Math.hypot(x-50,y-50)
    gates.sort((a,b)=>angle(b)-angle(a))
    const [x,y]=gates.shift()
    const distance=p=>Math.hypot(x-p.x,y-p.y)
    return {x,y,name:q.name,via:[...plots].sort((a,b)=>distance(a)-distance(b))[0]}
  })
  return {sites,estates,standing,roads,branches}
}
