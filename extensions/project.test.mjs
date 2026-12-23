import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {temp} from './engine.mjs'
import {project} from './project.mjs'
import {hue,bruce,plan} from './hue.mjs'
import {preview} from './paths.mjs'
test('HueForge FR',()=>{
assert.deepEqual(plan({text:'Commencez par le Noir\nÀ la couche n° 8 (0,72 mm), passez au Jade Blanc\nÀ la couche n° 13 (1,12 mm), passez au Rouge\nÀ la couche n° 24 (2 mm), passez au Jaune\nÀ la couche n° 29 (2,4 mm), passez au Noir pour le reste.'}),plan(bruce))
assert.throws(()=>plan({start:4,swaps:[[7,2,.56]]}))
assert.deepEqual(plan({start:4,swaps:[[7,2],[12,3],[15,1]]}).map(x=>x.z),[.16,.64,1.04,1.28])})
export function cube(w=10,d=10){
let file=temp()+'/cube.obj'
fs.writeFileSync(file,'v 0 0 0\nv '+w+' 0 0\nv '+w+' '+d+' 0\nv 0 '+d+' 0\nv 0 0 3\nv '+w+' 0 3\nv '+w+' '+d+' 3\nv 0 '+d+' 3\nf 4 3 2 1\nf 5 6 7 8\nf 1 2 6 5\nf 2 3 7 6\nf 3 4 8 7\nf 4 1 5 8\n')
return file}
test('Flash Studio 4 têtes et relecture',{skip:!process.env.FLASH_TEST},()=>{
for(let a of [bruce,{start:4,swaps:[[7,2],[12,3],[15,1]],labels:['Blanc','Bleu gris','Orange','Noir'],colors:['#ffffff','#618397','#ff9200','#000000']}]){
let p=hue('create',{...a,file:a===bruce?cube():cube(139.77,210),transform:[1,0,0,0,1,0,0,0,1,20,20,0]})
let q=project('edit',{file:p.file,id:2,head:4})
assert.equal(project('read',q).settings.initial_layer_print_height,'0.16')
assert.deepEqual(fs.readFileSync(q.backup),fs.readFileSync(p.file))
let file=project('slice',q).gcode[0]
assert.ok(hue('verify',{...a,file}).depositsMatch)
assert.equal(preview({file,layer:1}).content[0].type,'image')}})
