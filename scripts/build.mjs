import {build} from 'esbuild'
import {readFileSync,writeFileSync} from 'node:fs'
const shared=name=>readFileSync('shared/'+name+'.mjs','utf8')
const script=[shared('map'),shared('routes'),shared('buildings'),shared('holdings').replace(/^import .*$/gm,'')].join('\n').replace(/^export /gm,'')
writeFileSync('public/map.js',script)
await build({entryPoints:['scripts/email-client.mjs'],bundle:true,minify:true,platform:'browser',format:'esm',target:'es2020',outfile:'public/keystone-auth-sdk.js'})
