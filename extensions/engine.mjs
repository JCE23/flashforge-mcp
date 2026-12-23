import fs from 'node:fs'
import {join,dirname,basename,resolve} from 'node:path'
import {tmpdir} from 'node:os'
import {spawnSync} from 'node:child_process'
export const bin=process.env.FLASHSTUDIO_BIN||'C:/Program Files/Flashforge/Flash Studio Desktop/flash studio.exe'
const root=process.env.FLASHSTUDIO_PROFILES||join(dirname(bin),'resources/profiles/Flashforge')
export const names={machine:'Flashforge Creator 5 Pro 0.4 nozzle',process:'0.08mm Standard @FF C5',filament:'Generic PLA @FF C5P'}
export function profile(role,name,seen=new Set(),vendor=root){
if(!Object.hasOwn(names,role)||basename(name)!==name||seen.has(name))throw Error('Profil invalide ou cycle '+name)
seen.add(name)
let p=[vendor,root,...fs.readdirSync(dirname(root)).map(x=>join(dirname(root),x))].flatMap(d=>[join(d,role,name+'.json'),join(d,role,'base',name+'.json')]).find(x=>fs.existsSync(x))
if(!p)throw Error('Parent absent '+name)
let j=JSON.parse(fs.readFileSync(p,'utf8').replace(/^\uFEFF/,''))
let base=j.inherits?profile(role,j.inherits,seen,dirname(dirname(p)).endsWith(role)?dirname(dirname(dirname(p))):dirname(dirname(p))):{}
delete j.inherits
return {...base,...j}
}
export const temp=()=>fs.mkdtempSync(join(tmpdir(),'ff-ext-'))
export function slice({file,settings={},colors=['#FFFFFF'],profiles={},project=false,exportOnly=false,extra=[]}){
const dir=temp()
function save(role,i=0){
let j=profile(role,profiles[role]||names[role])
Object.assign(j,role==='process'?settings:role==='filament'?{default_filament_colour:[colors[i]]}:{},{type:role,from:'system',instantiation:'true'})
let path=join(dir,role+i+'.json');fs.writeFileSync(path,JSON.stringify(j));return path
}
let args=project?[]:['--load-settings',save('machine')+';'+save('process'),'--load-filaments',colors.map((_,i)=>save('filament',i)).join(';'),'--curr-bed-type','High Temp Plate','--ensure-on-bed']
let r=spawnSync(bin,[...args,...(exportOnly?['--export-3mf','project.3mf']:['--slice','0']),'--outputdir',dir,...extra,resolve(file)],{cwd:dir,windowsHide:true,timeout:900000,encoding:'utf8',maxBuffer:16777216})
let files=fs.readdirSync(dir)
let gcode=files.filter(x=>x.endsWith('.gcode')).map(x=>join(dir,x))
if(r.error||(!exportOnly&&!gcode.length)||r.status)throw Error(JSON.stringify({dir,files,status:r.status,error:r.error?.message,log:(r.stderr+r.stdout).slice(-600)}))
return {dir,gcode,files}
}


