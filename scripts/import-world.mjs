import {mkdirSync,readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {openGame} from '../server/database.mjs'
const dir=process.env.DATA_DIR||'./data'
mkdirSync(dir,{recursive:true})
const game=openGame(resolve(dir,'keystone.sqlite'))
try{
  game.restore(readFileSync(process.argv[2]||'private/Real-Philadelphia.sql','utf8'))
  console.log('Restore complete. Cities:',game.prepare('SELECT count(*) AS total FROM cities').bind().all().results[0].total)
}finally{game.close()}
