import {drills,rating} from '../public/pantry-rating.js'
import assert from 'node:assert/strict'
import test from 'node:test'
test('Pantry rating thresholds for both scales',()=>{
 for(let i=0;i<9;i++)for(const gender of ['nam','nu']){
  const hits=drills.map(d=>d[3][i])
  assert.equal(rating(hits,gender,true).score,(((gender==='nam'?25:20)+i)/10).toFixed(1)+(i===8?'+':''))
 }
 assert.equal(rating(Array(9).fill(0),'nam').score,'Dưới 2.5')
 assert.throws(()=>rating([4],'nu'))
 assert.throws(()=>rating(Array(9).fill(21),'nam'))
})
test('PVNA 6.0 final only gates overall ratings strictly above 3.0',()=>{
 for(const [i,expected] of ['2.5','2.6','2.7','2.8','2.9','3.0','3.1','3.2','3.3+'].entries()){
  const hits=drills.map(d=>d[3][i])
  const eligible=rating(hits,'nam',true)
  assert.equal(eligible.score,expected)
  for(const answer of [undefined,null,false,'false']){
   const result=rating(hits,'nam',answer)
   assert.equal(result.needsFinal,i>5)
   assert.equal(result.score,i>5?'2.9':expected)
   assert.deepEqual(result.labels,eligible.labels)
  }
  assert.equal(rating(hits,'nu').needsFinal,false)
 }
})
