import {DatabaseSync} from 'node:sqlite'
import {readFileSync,readdirSync} from 'node:fs'
export function database(){
  const sql=new DatabaseSync(':memory:')
  for(const file of readdirSync('drizzle').filter(f=>f.endsWith('.sql')).sort()){
    sql.exec(readFileSync('drizzle/'+file,'utf8'))
  }
  return {
    prepare(statement){
      const query=sql.prepare(statement)
      return {bind(...args){return {
        select:/^SELECT/i.test(statement.trim()),
        all(){return {results:query.all(...args)}},
        run(){return {meta:query.run(...args)}}
      }}}
    },
    batch(statements){
      sql.exec('BEGIN IMMEDIATE')
      const answers=statements.map(s=>s.select?s.all():s.run())
      sql.exec('COMMIT')
      return answers
    }
  }
}
