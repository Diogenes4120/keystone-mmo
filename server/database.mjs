import {DatabaseSync} from 'node:sqlite'
import {readFileSync,readdirSync} from 'node:fs'

export function openGame(filename){
  const sql=new DatabaseSync(filename)
  sql.exec('PRAGMA busy_timeout=5000;PRAGMA journal_mode=WAL;PRAGMA foreign_keys=ON')
  function tx(work){
    sql.exec('BEGIN IMMEDIATE')
    try{const result=work();sql.exec('COMMIT');return result}
    catch(error){sql.exec('ROLLBACK');throw error}
  }
  const dir=new URL('../drizzle/',import.meta.url)
  sql.exec('CREATE TABLE IF NOT EXISTS applied_migrations(name TEXT PRIMARY KEY)')
  const applied=sql.prepare('SELECT 1 FROM applied_migrations WHERE name=?')
  const save=sql.prepare('INSERT INTO applied_migrations VALUES (?)')
  for(const name of readdirSync(dir).filter(f=>f.endsWith('.sql')).sort()){
    if(!applied.get(name))tx(()=>{sql.exec(readFileSync(new URL(name,dir),'utf8'));save.run(name)})
  }
  return {
    prepare(statement){
      const query=sql.prepare(statement),read=query.columns().length>0
      return {bind(...args){return {
        read,
        all(){return {results:query.all(...args)}},
        run(){return {meta:query.run(...args)}}
      }}}
    },
    batch(statements){return tx(()=>statements.map(s=>s.read?s.all():s.run()))},
    restore(source){
      return tx(()=>{
        for(const {name} of sql.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name!='applied_migrations'").all()){
          if(sql.prepare('SELECT 1 FROM "'+name.replaceAll('"','""')+'" LIMIT 1').get())throw Error('Restore requires an empty world.')
        }
        sql.exec(source)
        if(sql.prepare('PRAGMA foreign_key_check').get()||sql.prepare('PRAGMA integrity_check').get().integrity_check!=='ok')throw Error('Database check failed.')
      })
    },
    close(){sql.close()}
  }
}
