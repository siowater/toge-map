'use strict'
function createPhotoAlbum(map,spots,focus){
  const $=id=>document.getElementById(id)
  const album=$('photoAlbum'),detail=$('photoDetail'),add=$('photoAdd'),grid=$('photoGrid')
  const input=$('photoFile'),note=$('photoNote'),status=$('photoStatus')
  const slot=$('cameraSlot')||document.createElement('span')
  slot.id='cameraSlot'
  if(!slot.isConnected)add.before(slot)
  slot.innerHTML=`<button type="button" id="photoCapture" disabled>
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M2 7h5l2-3h6l2 3h5v13H2Z"/><circle cx="12" cy="13" r="4"/></svg>
    写真を撮る</button>
    <input type="file" id="photoCamera" accept="image/*" capture="environment" hidden>
    <small>停車中に撮影してください。撮影位置がない場合は現在地を使います。</small>`
  const capture=$('photoCapture'),camera=$('photoCamera')
  let shooting
  let session,selected,preview,moving
  const located=p=>Number.isFinite(p.lat)&&Number.isFinite(p.lon)
  const errorText=e=>e?.message||'写真を処理できませんでした。'
  function describe(p){
    if(!located(p))return '位置未設定'
    if(p.offRoute)return 'コース外'
    return (p.d/1000).toFixed(2)+' km'
  }
  function marker(record){
    const p={...record,isPhoto:true,type:'photo',manual:true}
    if(located(p)){
      p.d=spotDistance(session.route,p)
      p.offRoute=distance(p,at(p.d))>500
    }
    return p
  }
  function draw(){
    const photos=session.rows.map(marker).sort((a,b)=>(a.d??Infinity)-(b.d??Infinity))
    $('photoCount').textContent=photos.length?' '+photos.length:''
    grid.replaceChildren()
    for(const p of photos){
      const button=document.createElement('button'),img=document.createElement('img')
      img.src=p.thumb
      img.alt=p.name
      button.append(img,document.createTextNode(describe(p)))
      button.onclick=()=>open(p)
      grid.append(button)
    }
    spots.setPhotos(photos.filter(p=>located(p)&&!p.offRoute),open)
  }
  function endMove(){
    moving=null
    $('photoPicking').hidden=true
    document.querySelector('.spotsBar').hidden=false
    map.pickSpot(null)
  }
  function reset(){
    session=null
    shooting=null
    grid.inert=false
    if(moving)endMove()
    $('photoCount').textContent=''
    status.textContent='読み込み中…'
    capture.disabled=add.disabled=true
    grid.replaceChildren()
  }
  async function load(routeKey,route){
    const s=session={routeKey,route,rows:[]}
    try{
      s.rows=await photoStore.list(routeKey)
      if(session!==s)return
      draw()
      status.textContent=s.rows.length?'写真をタップして表示・編集できます。':'撮影位置のある写真は自動で配置します。'
      capture.disabled=add.disabled=false
    }catch(e){
      if(session===s)status.textContent=errorText(e)
    }
  }
  $('photos').onclick=()=>{
    if(moving)endMove()
    spots.cancelPick()
    $('albumRoute').textContent=$('name').textContent
    if(!session)status.textContent='写真用の保存領域を準備できません。ブラウザの設定をご確認ください。'
    album.showModal()
  }
  add.onclick=()=>input.click()
  capture.onclick=()=>{
    shooting={session,started:Date.now()}
    camera.click()
  }
  camera.oncancel=()=>{ shooting=null }
  camera.onchange=()=>{
    const shot=shooting
    shooting=null
    if(shot?.session===session)importPhotos(camera,shot)
    else camera.value=''
  }
  input.onchange=()=>importPhotos(input)
  // Camera capture is only a hint on some devices. Never place an older file at today's location.
  function freshLocation(file,shot){
    const recent=()=>file.lastModified>=shot.started-2000 && Math.abs(Date.now()-file.lastModified)<=30000
    if(!recent()||!navigator.geolocation)return null
    return new Promise(resolve=>{
      const timer=setTimeout(()=>resolve(null),8500)
      const finish=value=>{clearTimeout(timer);resolve(value)}
      try{
        navigator.geolocation.getCurrentPosition(({coords,timestamp})=>{
          const {latitude:lat,longitude:lon,accuracy}=coords
          finish(recent() && Math.abs(Date.now()-timestamp)<=30000 &&
            accuracy>0 && accuracy<=100 && Math.abs(lat)<=90 && Math.abs(lon)<=180
            ? {lat,lon,method:'現在地'} : null)
        },()=>finish(null),{enableHighAccuracy:true,maximumAge:0,timeout:8000})
      }catch{finish(null)}
    })
  }
  async function importPhotos(source,shot){
    const files=Array.from(source.files),s=session
    source.value=''
    if(!s||!files.length||add.disabled)return
    capture.disabled=add.disabled=true
    grid.inert=true
    let added=0,unplaced=0,far=0,reason=''
    for(const [i,file] of files.entries()){
      if(session!==s)return
      status.textContent='写真を取り込み中　'+(i+1)+' / '+files.length
      try{
        const result=await preparePhoto(file)
        if(session!==s)return
        const record={...result,routeKey:s.routeKey,id:crypto.randomUUID(),name:file.name,
          comment:'',method:located(result)?'GPS':'未設定'}
        if(shot&&!located(record)){
          status.textContent='撮影地点を確認中…'
          Object.assign(record,await freshLocation(file,shot))
          if(session!==s)return
        }
        await photoStore.put(record)
        if(session!==s)return
        s.rows.push(record)
        added++
        if(!located(record))unplaced++
        else if(marker(record).offRoute)far++
      }catch(e){reason=errorText(e)}
    }
    if(session!==s)return
    grid.inert=false
    capture.disabled=add.disabled=false
    draw()
    status.textContent=added+'枚保存、'+(added-unplaced-far)+'枚を自動配置。'+
      (unplaced?'位置情報なし '+unplaced+'枚。':'')+(far?'コース外 '+far+'枚。':'')+
      (far+unplaced?'写真を開いて位置を指定できます。':'')+
      (reason?'読込失敗 '+(files.length-added)+'枚。'+reason:'')
  }
  function release(){
    if(preview)URL.revokeObjectURL(preview)
    preview=null
    $('photoLarge').removeAttribute('src')
  }
  detail.onclose=()=>{if(!detail.open)release()}
  function open(p){
    if(moving)endMove()
    selected=session.rows.find(r=>r.id===p.id)
    release()
    preview=URL.createObjectURL(p.blob)
    $('photoLarge').src=preview
    $('photoTitle').textContent=p.name
    $('photoPosition').textContent=!located(p)?'位置情報なし。地図から指定できます。':
      p.offRoute?'コースから500m以上離れています。地図には未表示です。':
      (p.method==='GPS'?'撮影位置':p.method==='現在地'?'撮影直後の現在地':'手動指定')+'　コース '+describe(p)+' 付近'
    $('photoShow').hidden=!located(p)||p.offRoute
    $('photoMove').textContent=located(p)?'位置を変更':'位置を指定'
    $('photoError').textContent=''
    note.value=p.comment
    detail.showModal()
  }
  $('photoShow').onclick=()=>{
    const p=marker(selected)
    detail.close()
    album.close()
    focus(p)
  }
  async function save(record,remove=false){
    const s=session
    detail.inert=true
    try{
      if(remove)await photoStore.remove(record.routeKey,record.id)
      else await photoStore.put(record)
      if(session!==s)return
      s.rows=remove?s.rows.filter(p=>p.id!==record.id):s.rows.map(p=>p.id===record.id?record:p)
      draw()
      detail.close()
      const msg=remove?'写真を削除しました。':'写真の変更を保存しました。'
      status.textContent=msg
      if(!album.open)notify(msg)
    }catch(e){
      if(detail.open)$('photoError').textContent=errorText(e)
      else notify(errorText(e))
    }finally{detail.inert=false}
  }
  $('photoSave').onclick=()=>save({...selected,comment:note.value})
  $('photoDelete').onclick=()=>{
    if(confirm('このコースの写真とコメントを削除しますか？ 元の写真は残ります。'))save(selected,true)
  }
  $('photoMove').onclick=()=>{
    moving={...selected,comment:note.value}
    detail.close()
    album.close()
    $('photoPicking').hidden=false
    document.querySelector('.spotsBar').hidden=true
    map.pickSpot(pos=>{
      const record=moving
      endMove()
      if(!record)return
      const updated={...record,...pos,method:'手動'}
      if(marker(updated).offRoute){
        notify('コースから500m以内を選んでください。位置は変更していません。')
        return
      }
      save(updated)
    })
  }
  $('cancelPhoto').onclick=endMove
  return {load,reset}
}
