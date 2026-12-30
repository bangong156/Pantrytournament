import './pair-appeal.css'

export function bindPairAppeals(root,db,context,eventId){
 for(const button of root.querySelectorAll('[data-appeal-pair]')){
  button.onclick=()=>{
   const id=button.dataset.appealPair
   const dialog=document.createElement('dialog')
   dialog.className='pair-appeal'
   dialog.setAttribute('aria-labelledby','pair-appeal-title')
   dialog.innerHTML=`<div class="pair-heading"><h2 id="pair-appeal-title">Kiện Cặp Này</h2><button type="button" class="ghost">Đóng</button></div>
   <div class="pair-target"><strong></strong><div></div><small></small></div>
   <form>
    <label>Tên người khiếu nại *<input required name="reporter" maxlength="120" autocomplete="name"></label>
    <label>Số điện thoại *<input type="tel" required name="phone" maxlength="25" autocomplete="tel"></label>
    <label>Nội dung khiếu nại *<textarea required name="reason" rows="4" maxlength="2000" placeholder="Bạn muốn ban tổ chức kiểm tra điều gì về cặp này?"></textarea></label>
    <small>Chỉ admin chính xem được thông tin người gửi và nội dung khiếu nại.</small>
    <button type="submit">Gửi khiếu nại</button>
   </form><p role="status"></p>`
   const form=dialog.querySelector('form'),close=dialog.querySelector('button'),send=form.querySelector('button'),status=dialog.querySelector('[role=status]')
   const target=dialog.querySelector('.pair-target')
   target.children[0].textContent=context.teamMap[id]
   target.children[1].textContent=context.t.name+' · '+context.eventName
   target.children[2].textContent=button.closest('article').querySelector('.roster-total').textContent
   close.onclick=()=>dialog.close()
   dialog.oncancel=e=>{if(send.disabled)e.preventDefault()}
   dialog.onclose=()=>dialog.remove()
   form.onsubmit=async e=>{
    e.preventDefault()
    if(send.disabled)return
    const {reporter,phone,reason}=form.elements
    const tel=phone.value.replace(/[\s().-]/g,'')
    if(!reporter.value.trim()||!reason.value.trim()){status.textContent='Vui lòng nhập tên và nội dung khiếu nại.';return}
    if(!/^[+]?[0-9]{8,15}$/.test(tel)){status.textContent='Vui lòng kiểm tra số điện thoại.';phone.focus();return}
    send.disabled=close.disabled=true
    status.textContent='Đang gửi…'
    try{
     const {error}=await db.rpc('pantry_submit_pair_appeal',{p_team:id,p_event:eventId,p_name:reporter.value.trim(),p_phone:tel,p_reason:reason.value.trim()})
     if(error)throw error
     form.reset()
     form.hidden=true
     status.textContent='Đã gửi khiếu nại đến admin chính.'
    }catch{status.textContent='Chưa gửi được khiếu nại. Vui lòng thử lại.'}
    finally{send.disabled=close.disabled=false}
   }
   document.body.append(dialog)
   dialog.showModal()
  }
 }
}
