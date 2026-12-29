'use strict'
// A group ride owns a new course. Never grant access to the personal source.
function createRideCopy(getClient,getOwner){
  const panel=document.createElement('dialog')
  panel.id='rideCopy'
  panel.className='spotPanel'
  panel.setAttribute('aria-labelledby','rideCopyTitle')
  panel.innerHTML=`
    <form method="dialog"><button>閉じる</button></form>
    <h2 id="rideCopyTitle">イベントを作る</h2>
    <p>「チーム」に保存します。参加者を追加するまで自分だけが見られます。</p>
    <label>イベント名<input id="rideCopyName" maxlength="120" placeholder="例　奥多摩の朝練"></label>
    <label>開催日（任意）<input type="date" id="rideCopyDate" min="0001-01-01" max="9999-12-31"></label>
    <label>開催状況<select id="rideCopyStatus"><option value="planned">予定</option><option value="completed">開催済み</option><option value="cancelled">中止</option></select></label>
    <section id="rideCopyCourse">
    <fieldset><legend>コースから除く距離（km）</legend>
      <label>スタートから<input id="rideCopyStart" type="number" min="0" step="0.1" value="0" inputmode="decimal"></label>
      <label>ゴールから<input id="rideCopyEnd" type="number" min="0" step="0.1" value="0" inputmode="decimal"></label>
    </fieldset>
    <div id="rideCopyPreview"></div>
    <p>保存するのは名前と経路・標高だけです。時刻、センサー情報、地点、写真はコピーしません。招待前に自宅付近や途中の立ち寄り先が経路に残っていないか確認してください。</p></section>
    <button id="rideCopySave" disabled>非公開で作成</button>
    <p id="rideCopyState" role="status"></p>`
  document.body.append(panel)
  const $=key=>panel.querySelector('#rideCopy'+key)
  const title=$('Name'),start=$('Start'),end=$('End'),preview=$('Preview'),save=$('Save'),state=$('State')
  const date=$('Date'),stage=$('Status')
  const dismiss=panel.querySelector('form button')
  const inputs=[start,end,title,date,stage,dismiss]
  let session
  const current=s=>s&&s===session&&getOwner()===s.owner&&panel.open
  function clear(){
    session=null
    panel.close()
    preview.replaceChildren()
    state.textContent=title.value=''
  }
  window.addEventListener('toge-user-change',clear)
  panel.oncancel=e=>{if(session?.sending)e.preventDefault()}
  panel.onclose=()=>{if(!panel.open)clear()}
  function redraw(){
    const s=session
    if(!current(s)||!s.points||s.sending)return
    save.disabled=true
    preview.replaceChildren()
    s.trimmed=null
    if(![start,end].every(el=>el.value!==''&&el.validity.valid)){
      state.textContent='除く距離を0.1km単位で入力してください。'
      return
    }
    const lo=start.valueAsNumber*1000,hi=s.total-end.valueAsNumber*1000
    const points=s.points.filter(p=>p.d>=lo&&p.d<=hi)
    if(!points.some((p,i)=>i&&p.seg===points[i-1].seg&&p.d>points[i-1].d)){
      state.textContent='経路が短すぎます。除く距離を減らしてください。'
      return
    }
    s.trimmed=points
    const card=routeCard({preview:ridePreview.encode(points),distance_m:points.at(-1).d-points[0].d})
    preview.append(card.querySelector('.routeThumb'),card.querySelector('.routeDistance'))
    state.textContent='作成後は「参加者管理」で仲間を追加できます。'
    save.disabled=!title.value.trim()
  }
  start.oninput=end.oninput=redraw
  title.oninput=()=>{save.disabled=!session||(!session.blank&&!session.trimmed)||!title.value.trim()||session.sending}
  save.onclick=async()=>{
    const s=session,name=title.value.trim()
    if(!current(s)||(!s.blank&&!s.trimmed)||s.sending||!name||!date.reportValidity())return
    s.sending=true
    for(const el of [...inputs,save])el.disabled=true
    state.textContent='保存中…'
    try{
      const xml=s.blank?null:writeGpx(s.trimmed,[],name)
      const {error}=await getClient().from('ride_events').insert({
        name,xml,owner_id:s.owner,held_on:date.value||null,status:stage.value
      })
      if(!current(s))return
      if(error)throw Error()
      clear()
      document.getElementById('cloudQuery').value=''
      document.getElementById('teamTab').click()
    }catch{
      if(current(s))state.textContent='作成を確認できません。「チーム」を確認してから再試行してください。'
    }finally{
      if(current(s)){
        s.sending=false
        for(const el of [...inputs,save])el.disabled=false
      }
    }
  }
  return async (record=null,fromActivity=false)=>{
    if(!getOwner()||(record&&record.user_id!==getOwner())||panel.open)return
    const s=session={owner:getOwner(),blank:!record}
    start.value=end.value='0'
    title.value=date.value=''
    stage.value=fromActivity?'completed':'planned'
    $('Course').hidden=s.blank
    for(const el of inputs)el.disabled=false
    save.disabled=true
    panel.showModal()
    if(s.blank){
      state.textContent='コースなしで作成します。参加者とアルバムを共有できます。'
      return
    }
    state.textContent='経路を確認中…'
    try{
      const xml=fromActivity?await activityTracks.original(getClient(),record):record.xml
      if(!current(s))return
      const points=parseRoute(xml)
      let prev,total=0
      for(const p of points){
        if(prev&&p.seg===prev.seg)total+=distance(prev,p)
        p.d=total
        prev=p
      }
      Object.assign(s,{points,total})
      redraw()
    }catch{if(current(s))state.textContent='経路を取得できません。通信を確認して開き直してください。'}
  }
}
