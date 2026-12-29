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
test('PVNA gate follows the gender scale',()=>{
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
  assert.equal(rating(hits,'nu').needsFinal,i>5)
 }
})
test('Match questions, finals and tournament frequency stack in order',()=>{
 for(const [gender,expected,limit,reduced,division] of [
  ['nam',['3.3+','3.2','3.0','2.9'],'2.9','2.6','nội dung 6.0 PVNA'],
  ['nu',['2.8+','2.7','2.5','2.4'],'2.4','2.1','đôi nữ 5.0 PVNA']
 ]){
  for(let errors=0;errors<4;errors++){
   const assess=(final,frequency)=>rating(Array(9).fill(20),gender,final,{errors,frequency,preference:0})
   assert.equal(assess(true,0).score,expected[errors])
   assert.equal(assess(true,0).division,division)
   assert.equal(assess(false,0).needsFinal,errors<2)
   assert.equal(assess(false,0).score,errors<2?limit:expected[errors])
   assert.equal(assess(false,1).score,errors===2?(gender==='nu'?'2.2':'2.7'):reduced)
  }
 }
 assert.equal(rating(Array(9).fill(20),'nam',true,{errors:0,frequency:1,preference:0}).score,'3.0')
 assert.equal(rating(drills.map(d=>d[3][1]),'nu',false,{errors:3,frequency:0,preference:0}).score,'2.1')
 assert.throws(()=>rating(Array(9).fill(20),'nam',true,{errors:4,frequency:0,preference:0}))
})
test('Preferred event deductions stack with frequency after PVNA eligibility',()=>{
 const hits=Array(9).fill(20)
 for(const [preference,expected] of ['3.3+','3.1','2.9','2.8'].entries()){
  const match={errors:0,frequency:0,preference}
  assert.equal(rating(hits,'nam',true,match).score,expected)
  assert.equal(rating(hits,'nu',true,match).score,['2.8+','2.6','2.4','2.3'][preference])
  assert.equal(rating(hits,'nam',false,{...match,frequency:1}).score,['2.6','2.4','2.2','2.1'][preference])
 }
 for(const preference of [undefined,-1,4,0.5])assert.throws(()=>rating(hits,'nam',true,{errors:0,frequency:0,preference}))
})
