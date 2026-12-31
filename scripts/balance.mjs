// Reproducible comparison. Every county builds all eight resource buildings
// and five civic buildings in rounds, without imports, research or troops.
// Wait for each round's inputs and build in parallel, respecting storage caps.
import {atlas} from '../shared/map.mjs'
import {hourlyRates,freightGoods} from '../shared/routes.mjs'
import {buildingCost,buildingRate,hallCost,goldFee,goldRate,upgradeSeconds,castleCost,storehouseCost,storageCapacity,watchCost,hospitalCost,wallStrength,neutralFort,garrisonDefense,crewSize} from '../shared/buildings.mjs'
import {fight} from '../db/battles.mjs'

function simulate(province){
  const goods=[...freightGoods,'Gold']
  let hours=0,level=1
  let stock=goods.map(()=>10)
  const delays=goods.map(()=>0)
  while(level<50){
    const costs=[...freightGoods.map((_,i)=>buildingCost(i,level)),...[hallCost,storehouseCost,castleCost,watchCost,hospitalCost].map(fn=>fn(level))].flat()
    const price=goods.map(g=>costs.filter(x=>x.name===g).reduce((n,x)=>n+x.amount,0))
    price[8]=13*goldFee(level)
    const rates=[...hourlyRates(province).map(b=>buildingRate(b,level)),goldRate(level)]
    const wait=price.map((v,i)=>Math.max(0,(v-stock[i])/rates[i]))
    const longest=Math.max(...wait),build=upgradeSeconds(level)/3600
    if(hours+longest+build>90*24)break
    delays[wait.indexOf(longest)]+=longest
    const cap=i=>i===8?Infinity:storageCapacity(level)
    stock=stock.map((v,i)=>{
      if(price[i]>cap(i))throw Error('Round exceeds storage capacity')
      return Math.min(cap(i),Math.min(cap(i),v+rates[i]*longest)-price[i]+rates[i]*build)
    })
    hours+=longest+build
    level++
  }
  return {level,days:hours/24,delays}
}
const results=atlas.provinces.map(simulate).sort((a,b)=>a.level-b.level)
console.log('90 days, 67 counties, synchronized development. Minimum / median / maximum levels:',...[0,33,66].map(i=>results[i].level))
console.log('Average hours waiting for each bottleneck',Object.fromEntries([...freightGoods,'Gold'].map((k,i)=>[k,Math.round(results.reduce((s,c)=>s+c.delays[i],0)/67)])))
for(const level of [1,10,25,50]){
  const hp=wallStrength(level),garrison=25*level,defense=garrisonDefense({infantry:garrison},true).defense
  const dst={castle:{level,hp,defense,stationed:{infantry:garrison}},alliedUnits:[]}
  compare('Fort '+level,dst,garrison)
}
for(const role of ['Count','King']){
  const dst=neutralFort(role)
  compare(role,dst,dst.guards.infantry+dst.guards.cannons)
}
function compare(label,dst,garrison){
  const results={}
  for(const [kind,escort] of [['cavalry',null],['cannons','infantry'],['cannons','cavalry']]){
    const run=n=>fight({action:'siege',destination:'Centre · Count',target:1,force:JSON.stringify([{kind,quantity:n,escort}])},null,dst)
    let min=0,max=100000
    while(max-min>1){
      const n=Math.floor((max+min)/2)
      if(run(n).prize)max=n
      else min=n
    }
    const even=run(Math.max(1,Math.floor(garrison/(escort?2:1))))
    results[kind+(escort?' + '+escort:'')]={breach:max,people:max*(crewSize(kind)+Number(!!escort)),equalNumbers:[even.outcome.attackLost,even.outcome.defenseLost,even.damage]}
  }
  console.log(label,results)
}
