import {drills,rating,preferences} from './pantry-rating.js'
const app=document.querySelector('#app')
let gender='',counts=[],step=-1,editing=false,pvnaFinalist=null,matchAnswers=null
const positions=['Khai cuộc','Kiểm soát','Tốc độ']
function court([x,y,a,b],hero=false){
 const path='M'+x+' '+y+' Q'+((x+a)/2-31)+' '+(b-16)+' '+a+' '+b
 return `<svg class="court" aria-hidden="true" viewBox="0 0 360 180">
 <defs><radialGradient id="ball" cx="30%" cy="20%" r="83%"><stop stop-color="#f6ff9c"/><stop offset=".7" stop-color="#d1f345"/><stop offset="1" stop-color="#94b42b"/></radialGradient></defs>
 <path fill="#41715b" d="M94 14H266L316 164H44Z"/><path fill="#739575" d="M78 62H282L298 109H62Z"/>
 <path stroke="#eef5d4" stroke-width="1.6" fill="none" d="M94 14H266L316 164H44ZM78 62H282M62 109H298M180 14V62M180 109V164"/>
 <path d="M64 78H296V86H64Z" fill="#102d24" opacity=".85"/><path d="M64 78H296" stroke="white" stroke-width="2"/>
 <circle cx="${a}" cy="${b}" r="15" fill="#deff7433" stroke="#edff97"/><circle cx="${a}" cy="${b}" r="5" fill="#deff74"/>
 <path d="${path}" stroke="#f9ffcd" stroke-width="2" stroke-dasharray="5 5" fill="none"/>
 <circle r="5" fill="#e7ff68"><animateMotion dur="2.4s" repeatCount="2" path="${path}"/></circle>
 <g transform="translate(${x} ${y}) scale(${hero?1:.26}) rotate(-20)">
 <circle r="35" fill="url(#ball)"/><g fill="#566d1c">
 <circle r="5"/><circle cy="-20" r="5"/><circle cy="20" r="5"/><ellipse cx="21" rx="4" ry="5"/><ellipse cx="-21" rx="4" ry="5"/>
 ${[45,135,225,315].map(n=>'<ellipse transform="rotate('+n+')" cx="25" rx="3.5" ry="5"/>').join('')}</g></g></svg>`
}
const info=`<details><summary>Cách tính điểm</summary><p>Mỗi bài có 9 mốc kỹ thuật. Mỗi mốc đạt được tính 1 bậc, chưa đạt mốc đầu tính 0. Lấy trung bình 9 bài rồi làm tròn đến bậc gần nhất.</p><p>Theo barem nội bộ Pantry, nam từ 2.5 đến 3.3+, nữ từ 2.0 đến 2.8+. Cùng số bóng đạt, thang nữ thấp hơn 0.5.</p><p>Số lỗi ở cú thứ 3 quyết định mức thực chiến (nam / nữ). Không lỗi được 3.3+ / 2.8+, 1–2 lỗi được 3.2 / 2.7, 3–4 lỗi được 3.0 / 2.5. Từ 5 lỗi lấy điểm 9 bài kỹ thuật, tối đa 2.9 / 2.4.</p><p>Trên 3.0 nam hoặc 2.5 nữ cần từng vào chung kết nội dung 6.0 PVNA hoặc đôi nữ 5.0 PVNA tương ứng. Nếu chưa, áp dụng 2.9 / 2.4. Ít đi giải trừ 0.3 điểm. Cộng thêm mức trừ theo nội dung ưu tiên, kể cả khi bạn ít đi giải.</p><ul>${preferences.map(p=>`<li>${p.label} · ${p.deduction?'Trừ '+(p.deduction/10).toFixed(1):'Giữ điểm'}</li>`).join('')}</ul></details>`
function render(){
 if(step<0){
 app.innerHTML=`<section class="hero"><small>09 BÀI THỬ &nbsp; / &nbsp; PICKLEBALL</small><h1>Bạn đang ở<br><em>trình nào?</em></h1>${court([72,133,228,32],true)}</section>
 <section class="paper"><h2>Chọn thang điểm</h2><div class="pair">${['nam','nu'].map((v,i)=>`<button data-g="${v}" aria-pressed="${gender===v}">${i?'Nữ':'Nam'}</button>`).join('')}</div>
 <p>9 bài thử, mỗi bài 20 quả và 3 câu hỏi thực chiến. Bạn có thể ước lượng theo những buổi chơi gần nhất hoặc nhập kết quả tập thật trên sân.</p>
 <button class="primary" id="start" ${gender?'':'disabled'}>Bắt đầu chấm trình &nbsp; →</button>${info}</section>`
 app.querySelectorAll('[data-g]').forEach(btn=>btn.onclick=()=>{gender=btn.dataset.g;app.querySelectorAll('[data-g]').forEach(b=>b.setAttribute('aria-pressed',b===btn));app.querySelector('#start').disabled=false})
 app.querySelector('#start').onclick=()=>go(0)
 }else if(step<drills.length)quiz()
 else if(step===9)matchQuestions()
 else result()
}
function go(i){step=i;render();window.scrollTo(0,0);app.querySelector('h1').tabIndex=-1;app.querySelector('h1').focus({preventScroll:true})}
function quiz(){
 const [name,en,task,, ,coords]=drills[step]
 app.innerHTML=`<section class="hero drill"><div class="line"><small>${positions[Math.floor(step/3)]}</small><b>0${step+1} / 09</b></div>
 <div class="progress">${drills.map((_,i)=>`<i class="${i<=step?'on':''}"></i>`).join('')}</div>
 <h1>${name}</h1><em>${en}</em>${court(coords)}</section>
 <section class="paper"><p class="task">${task}</p><div class="line"><h2>Số quả đạt</h2><output for="hits" aria-live="polite"></output></div>
 <div class="scale"><button aria-label="Giảm một quả" id="less">−</button><input type="range" id="hits" aria-label="Số quả đạt trên 20" min="0" max="20" value="${counts[step]??10}"><button aria-label="Tăng một quả" id="more">+</button></div>
 <div class="fast">${[0,5,10,15,20].map(n=>`<button data-n="${n}">${n}</button>`).join('')}</div>
 <div class="actions"><button id="back" aria-label="Quay lại">←</button><button class="primary" id="next">${editing?'Cập nhật thẻ':step===8?'Thực chiến':'Tiếp theo'} &nbsp; →</button></div></section>`
 const range=app.querySelector('input'),next=app.querySelector('#next')
 function set(n){
 counts[step]=n
 if(n!=null)range.value=n
 app.querySelector('output').textContent=(n??'—')+' / 20'
 next.disabled=n==null
 app.querySelectorAll('[data-n]').forEach(b=>b.setAttribute('aria-pressed',Number(b.dataset.n)===n))
 }
 range.oninput=range.onchange=range.onclick=()=>set(Number(range.value))
 app.querySelectorAll('[data-n]').forEach(b=>b.onclick=()=>set(Number(b.dataset.n)))
 app.querySelector('#less').onclick=()=>set(Math.max(0,Number(range.value)-1))
 app.querySelector('#more').onclick=()=>set(Math.min(20,Number(range.value)+1))
 app.querySelector('#back').onclick=()=>go(editing?10:step-1)
 next.onclick=()=>go(editing?10:step+1)
 set(counts[step])
}
const misses=['Không hỏng quả nào','Hỏng 1–2 quả','Hỏng 3–4 quả','Hỏng từ 5 quả']
function matchQuestions(){
 const choices=(name,labels,selected)=>labels.map((text,i)=>`<label><input type="radio" required name="${name}" value="${i}" ${i===selected?'checked':''}>${text}</label>`).join('')
 app.innerHTML=`<section class="hero drill"><small>SAU 9 BÀI KỸ THUẬT</small><h1>Vào trận thật</h1><br></section>
 <form class="paper match-questions">
 <fieldset><legend>1. Trong một trận, bạn thường đánh hỏng bao nhiêu quả ở cú thứ 3?</legend>
 ${choices('errors',misses,matchAnswers?.errors)}</fieldset>
 <fieldset><legend>2. Bạn có thường xuyên đi đánh giải không?</legend>
 ${choices('frequency',['Có, thường xuyên','Ít khi hoặc chưa từng'],matchAnswers?.frequency)}</fieldset>
 <fieldset><legend>3. Bạn thường ưu tiên chọn những nội dung giải nào?</legend>
 ${choices('preference',preferences.map(p=>p.label),matchAnswers?.preference)}</fieldset>
 <div class="actions"><button type="button" id="back" aria-label="Về bài cuối">←</button><button class="primary">Tiếp tục →</button></div></form>`
 app.querySelector('#back').onclick=()=>{editing=false;go(8)}
 app.querySelector('form').onsubmit=e=>{
  e.preventDefault()
  const data=new FormData(e.target)
  matchAnswers={errors:Number(data.get('errors')),frequency:Number(data.get('frequency')),preference:Number(data.get('preference'))}
  go(10)
 }
}
function result(){
 const {levels,score,labels,needsFinal,capped,division,afterThird}=rating(counts,gender,pvnaFinalist,matchAnswers)
 if(needsFinal&&pvnaFinalist===null){
  app.innerHTML=`<section class="hero drill"><small>THÀNH TÍCH THI ĐẤU</small><h1>Bạn đã từng vào chung kết ${division} chưa?</h1><br></section>
  <section class="paper"><article>Để giữ mức điểm trên ${gender==='nu'?'2.5':'3.0'}, bạn cần từng vào chung kết nội dung này. Nếu chưa, mức điểm áp dụng là ${gender==='nu'?'2.4':'2.9'} trước khi xét tần suất thi đấu và nội dung ưu tiên.</article>
  <div class="pair"><button id="noFinal">Chưa</button><button class="primary" style="width:auto" id="yesFinal">Đã vào chung kết</button></div>
  <p class="note">Thành tích do bạn tự khai. Kết quả này không thay đổi điểm chính thức trên hồ sơ.</p>
  <button id="review">← Sửa câu trả lời thực chiến</button></section>`
  app.querySelector('#review').onclick=()=>go(9)
  for(const answer of [false,true]){
   app.querySelector(answer?'#yesFinal':'#noFinal').onclick=()=>{pvnaFinalist=answer;go(10)}
  }
  return
 }
 if(!needsFinal)pvnaFinalist=null
 const preference=preferences[matchAnswers.preference]
 const statusLine=needsFinal?(capped?'Chưa vào':'Đã vào')+' chung kết '+division+' (tự khai)':''
 const strong=levels.indexOf(Math.max(...levels)),weak=levels.indexOf(Math.min(...levels)),even=levels[strong]===levels[weak]
 const title=even?'Đồng đều cả 9 bài':'Điểm mạnh · '+drills[strong][0]
 const scale=gender==='nam'?'Nam':'Nữ'
 app.innerHTML=`<section class="hero card"><small>THẺ TRÌNH &nbsp; / &nbsp; ${scale} &nbsp; · &nbsp; TỰ CHẤM</small><h1>${score}</h1><strong>${title}</strong>
 <div class="chart">${levels.map((n,i)=>`<div><i style="height:${4+n*9}px"></i>${i+1}</div>`).join('')}</div></section>
 <section class="paper"><p class="note">Điểm kỹ thuật tham khảo. Điểm trên hồ sơ VĐV vẫn giữ nguyên.</p>
 <article class="match-summary"><small>THỰC CHIẾN</small>
 <p>Cú thứ 3 · ${misses[matchAnswers.errors]} · ${afterThird}</p>
 ${needsFinal?`<p>${statusLine}${capped?' · '+(gender==='nu'?'2.4':'2.9'):''}</p>`:''}
 <p>${matchAnswers.frequency?'Ít đi giải · Trừ 0.3 điểm':'Thường xuyên đi giải · Giữ điểm'}</p>
 <p>Nội dung ưu tiên · ${preference.label} · ${preference.deduction?'Trừ '+(preference.deduction/10).toFixed(1)+' điểm':'Giữ điểm'}</p>
 <button id="changeMatch">Sửa thực chiến</button>
 ${needsFinal?'<button id="changeFinal">Sửa thành tích</button>':''}</article>
 <article><small>BUỔI TẬP TIẾP THEO</small><h2>${drills[weak][0]}</h2>${drills[weak][4]}</article>
 <button class="primary" id="share">Chia sẻ thẻ trình ↗</button><div role="status"></div>
 <h2>9 bài kỹ thuật</h2><p>Chạm vào từng bài để sửa số quả đạt.</p>
 ${drills.map(([name],i)=>`<button class="row" data-edit="${i}"><span>${i+1}. ${name}</span><span>${counts[i]}/20</span><b>${labels[i]} ›</b></button>`).join('')}
 ${info}<button id="reset">Chấm lại từ đầu</button></section>`
 app.querySelectorAll('[data-edit]').forEach(b=>b.onclick=()=>{editing=true;go(Number(b.dataset.edit))})
 app.querySelector('#changeMatch').onclick=()=>go(9)
 app.querySelector('#changeFinal')?.addEventListener('click',()=>{pvnaFinalist=null;go(10)})
 app.querySelector('#reset').onclick=()=>{pvnaFinalist=null;matchAnswers=null;editing=false;counts=[];gender='';go(-1)}
 app.querySelector('#share').onclick=async()=>{
 const text='THE PANTRY • Điểm tự chấm '+scale+' '+score+'\n'+title+'\n'+location.origin+location.pathname
 const status=app.querySelector('[role=status]')
 try{
 const file=await makeCard(scale,score,title,levels,labels,statusLine)
 if(navigator.canShare?.({files:[file]}))await navigator.share({files:[file],text})
 else{
 const link=document.createElement('a')
 link.href=URL.createObjectURL(file);link.download=file.name;link.click()
 setTimeout(()=>URL.revokeObjectURL(link.href),30000)
 status.textContent='Đã tạo ảnh thẻ trình. Bạn có thể gửi ảnh này cho bạn bè.'
 }
 }
 catch(e){if(e.name!=='AbortError')status.textContent=text}
 }
}
render()
async function makeCard(scale,score,title,levels,labels,statusLine){
 const canvas=document.createElement('canvas')
 canvas.width=1080;canvas.height=1350
 const c=canvas.getContext('2d')
 const lime='#dcfa75',green='#143628'
 function print(value,x,y,size,color='white'){
 c.fillStyle=color;c.font='bold '+size+'px system-ui, sans-serif';c.fillText(value,x,y)
 }
 c.fillStyle=green;c.fillRect(0,0,1080,1350)
 print('THE PANTRY    /    PICKLEBALL',68,95,33,lime)
 print('TỰ CHẤM   •   '+scale.toUpperCase(),68,180,29)
 print(score,58,347,164,lime)
 print(title,68,427,42)
 if(statusLine)print(statusLine,68,473,27,lime)
 levels.forEach((level,i)=>{
 const y=537+i*79
 print(drills[i][0],68,y,32)
 c.fillStyle='#365847';c.fillRect(440,y-22,340,18)
 c.fillStyle=lime;c.fillRect(440,y-22,340*level/9,18)
 c.textAlign='right';print(labels[i],1012,y,32,lime);c.textAlign='left'
 })
 print('Điểm tham khảo    •    giaipantry.com/cham-trinh.html',68,1280,30)
 const blob=await new Promise(resolve=>canvas.toBlob(resolve))
 if(!blob)throw Error('PNG')
 return new File([blob],'Pantry-Cham-Trinh.png',{type:'image/png'})
}
