import {drills,rating} from '../public/pantry-rating.js'
import assert from 'node:assert/strict'
import test from 'node:test'
test('Pantry rating thresholds for both scales',()=>{
 for(let i=0;i<9;i++)for(const gender of ['nam','nu']){
  const hits=drills.map(d=>d[3][i])
  assert.equal(rating(hits,gender).score,(((gender==='nam'?25:20)+i)/10).toFixed(1)+(i===8?'+':''))
 }
 assert.equal(rating(Array(9).fill(0),'nam').score,'Dưới 2.5')
 assert.throws(()=>rating([4],'nu'))
 assert.throws(()=>rating(Array(9).fill(21),'nam'))
})
