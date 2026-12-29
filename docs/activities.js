'use strict'
// Both the shelf and the atlas request lightweight outlines first. Older
// records keep their original segmented geometry until a preview is available.
const activityTracks=(()=>{
  const missing=e=>e?.code==='42703'||e?.code==='PGRST204'
  function valid(preview){
    return Array.isArray(preview)&&preview.length>0&&preview.every(line=>
      Array.isArray(line)&&line.length>=2&&line.every(p=>Array.isArray(p)&&p.length===2&&
        Number.isFinite(p[0])&&Math.abs(p[0])<=180&&Number.isFinite(p[1])&&Math.abs(p[1])<=90))
  }
  async function page(client,uid,start,count,signal,legacy=false,sport=''){
    const request=client.from('ride_activities')
      .select('id,user_id,name,created_at,started_at,distance_m,route_id,sport,'+(legacy?'xml':'preview'))
      .eq('user_id',uid).order('created_at',{ascending:false}).order('id').range(start,start+count-1)
    if(sport)request.eq('sport',sport)
    if(signal)request.abortSignal(signal)
    const {data,error}=await request
    if(!legacy&&missing(error))return page(client,uid,start,Math.min(count,10),signal,true,sport)
    if(error||!data||data.some(r=>r.user_id!==uid))throw Error()
    return {data,legacy,count}
  }
  async function original(client,row,signal){
    if(row.xml)return row.xml
    const request=client.from('ride_activities').select('id,user_id,xml')
      .eq('user_id',row.user_id).eq('id',row.id)
    if(signal)request.abortSignal(signal)
    const {data,error}=await request.single()
    if(error||!data||data.id!==row.id||data.user_id!==row.user_id||!data.xml)throw Error()
    return data.xml
  }
  return {missing,valid,page,original}
})()
// The private ride library never calls the route upload or public sharing APIs.
function createActivities(getClient,getOwner,status,open,close,makeRide){
  const $=id=>document.getElementById(id)
  const shelf=$('activityShelf')
  shelf.innerHTML=`
    <div class="cloudInfo"><strong>走行記録 ・ 自分のみ</strong><button id="activityRefresh">更新</button></div>
    <button id="atlasOpen"><svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="#ffffffe0" stroke-linejoin="round" stroke-width="1.7" d="M2 5l7-3 6 3 7-3v17l-7 3-6-3-7 3zM9 2v17m6-14v17"/><path d="M3 15l6-5 6 4 6-6" fill="none" stroke="#f7ff49" stroke-width="3"/></svg>走った道を重ねる</button>
    <p>GPXを開いてから、ここで走行記録として保存できます。計画と関連付けても他の人には共有されません。</p>
    <div id="activityImport">
      <strong id="activitySource"></strong>
      <label for="activitySport">種目</label><select id="activitySport"></select>
      <label for="activityPlan">計画ルート（任意）</label>
      <select id="activityPlan"></select>
      <button id="activitySave">走行記録として保存</button>
    </div>
    <p>記録をタップすると地図・標高グラフを表示します。動画は端末から選んでください。</p>
    <label class="sportFilter" for="activityFilter">一覧の種目<select id="activityFilter"><option value="">すべての種目</option></select></label>
    <div id="activityRows"></div><button id="activityMore" hidden>さらに読み込む</button>`
  const rows=$('activityRows'),more=$('activityMore'),save=$('activitySave'),plan=$('activityPlan')
  const date=new Intl.DateTimeFormat('ja-JP',{year:'numeric',month:'2-digit',day:'2-digit'})
  let openSequence=0,generation=0,plansReady=false,plans=[],offset=0,source=null,busy=false
  const filter=$('activityFilter'),sportSelect=$('activitySport')
  rideSports.options(filter,'')
  rideSports.options(sportSelect,'unknown')
  const detected=new WeakMap()
  filter.onchange=()=>list()
  window.addEventListener('toge-user-change',()=>{filter.value=''})
  const bulk=createBulkImport(shelf,getClient,getOwner,()=>{filter.value='';list()})
  const atlas=createRideAtlas(getClient,getOwner)
  $('atlasOpen').onclick=()=>atlas()
  function reset(){
    generation++
    bulk.reset()
    rows.replaceChildren()
    more.hidden=true
    offset=0
    plansReady=false
    plans=[]
    source=null
    $('activitySource').textContent=''
    plan.replaceChildren()
    sportSelect.disabled=true
    sportSelect.value='unknown'
    plan.disabled=save.disabled=true
  }
  function options(select,id){
    select.replaceChildren(new Option('関連付けなし',''))
    for(const p of plans)select.add(new Option(p.name,p.id))
    if(id&&!plans.some(p=>p.id===id))select.add(new Option('計画名を取得できません',id))
    select.value=id||''
  }
  function prepare(uid,available){
    const f=currentFile
    source=f?.activityInfo&&!f.activityId&&(!f.spotCloud||f.planOwner===uid)?f:null
    $('activitySource').textContent=source?source.name+(source.activityInfo.started_at===null?'（走行日不明）':''):
      f?.activityId?'保存済みの走行記録です':f?'端末または自分の計画ルートからGPXを開いてください':'GPXを開いてください'
    if(source&&!detected.has(source))detected.set(source,rideSports.detect(source.xml))
    sportSelect.value=source?detected.get(source):'unknown'
    sportSelect.disabled=!source
    options(plan,null)
    plan.disabled=!source||!available||!plans.length
    save.disabled=!source||busy
  }
  async function getPlans(client,uid,token){
    for(let start=0;token===generation;start+=100){
      const {data,error}=await client.from('ride_routes').select('id,name').eq('user_id',uid)
        .order('name').order('id').range(start,start+99)
      if(error||!data||token!==generation)return false
      plans.push(...data)
      if(data.length<100)return true
    }
    return false
  }
  async function list(again=false,notice=''){
    if(!again)reset()
    const uid=getOwner(),client=getClient(),token=++generation
    if(!uid)return
    more.hidden=true
    status('走行記録を読み込み中…')
    try{
      const [res,available]=await Promise.all([
        activityTracks.page(client,uid,offset,10,undefined,false,filter.value),
        again?plansReady:getPlans(client,uid,token).catch(()=>false)
      ])
      if(token!==generation)return
      plansReady=available
      if(!available)plans=[]
      if(!again)prepare(uid,available)
      for(const record of res.data){
        if(!activityTracks.valid(record.preview)){
          record.preview=null
          try{record.xml=await activityTracks.original(client,record)}catch{}
          if(token!==generation)return
        }
        append(record,available)
      }
      offset+=res.data.length
      more.hidden=res.data.length<10
      status(!available?'計画一覧を取得できません。「更新」で再試行できます。':offset?notice:filter.value?'この種目の記録はありません。':'まだ走行記録がありません。')
    }catch{
      if(token!==generation)return
      more.hidden=!again
      status('走行記録を取得できません。通信とログイン状態を確認して更新してください。')
    }
  }
  async function change(operation,insert=false){
    if(busy||!getOwner())return
    const token=generation
    busy=true
    shelf.inert=true
    status('クラウドに反映中…')
    try{
      const {data,error}=await operation()
      if(token!==generation)return
      if(insert&&error?.code==='23505')return status('同じ走行記録はすでに保存されています。')
      if(error||(!insert&&!data?.length))throw Error()
      if(insert)filter.value=''
      await list(false,insert?'走行記録を非公開で保存しました。':'')
    }catch{
      if(token===generation)status('反映できません。通信やファイルサイズを確認し、「更新」で保存状態を確認してください。')
    }finally{
      busy=false
      shelf.inert=false
      save.disabled=!source
    }
  }
  save.onclick=()=>{
    const uid=getOwner()
    if(!source||!uid||source!==currentFile)return
    const {name,xml,activityInfo:{started_at,distance_m}}=source
    if(!confirm($('accountName').textContent+' に「'+name+'」を非公開で保存します。位置・時刻・センサー情報などを含むGPX全体を送信します。よろしいですか？'))return
    const data={name,xml,user_id:uid,sport:sportSelect.value,route_id:plan.value||null,distance_m,
      started_at:started_at===null?null:new Date(started_at).toISOString()}
    change(async()=>{
      const fields=await ridePreview.fields(xml)
      if(getOwner()!==uid)throw Error()
      const insert=body=>getClient().from('ride_activities').insert(body)
      const result=await insert({...data,...fields})
      return activityTracks.missing(result.error)&&getOwner()===uid?insert(data):result
    },true)
  }
  function append(record,available){
    const {id,user_id,name,xml,created_at,started_at,route_id}=record
    const row=document.createElement('div')
    row.className='cloudRow'
    const file={name,xml,createdAt:created_at,activityId:id,spotCloud:{activityId:id,items:[]}}
    const card=routeCard({...file,preview:record.preview,distance_m:record.distance_m})
    const sport=Object.hasOwn(rideSports.labels,record.sport)?record.sport:'unknown'
    const badge=document.createElement('small')
    badge.className='sportLabel'
    badge.style.setProperty('--sport',rideSports.colors[sport])
    badge.textContent=rideSports.labels[sport]
    const info=document.createElement('small')
    info.textContent=started_at?'走行日 '+date.format(new Date(started_at)):'走行日不明'
    card.querySelector('.routeDate').before(badge,info)
    card.onclick=async()=>{
      if(user_id!==getOwner())return
      const token=generation,request=++openSequence
      card.disabled=true
      try{
        const xml=await activityTracks.original(getClient(),record)
        if(request!==openSequence||token!==generation||user_id!==getOwner()||!$('routes').open)return
        open({...file,xml})
      }catch{
        if(request===openSequence&&token===generation)status('走行記録を開けません。通信とGPXの内容をご確認ください。')
      }finally{card.disabled=false}
    }
    const tools=document.createElement('div')
    tools.className='cloudTools'
    const link=document.createElement('select')
    link.className='activityLink'
    link.setAttribute('aria-label',name+' の計画ルート')
    options(link,route_id)
    link.disabled=!available||(!plans.length&&!route_id)
    const update=document.createElement('button')
    update.className='activityUpdate'
    update.textContent='関連を保存'
    update.disabled=true
    link.onchange=()=>update.disabled=link.value===(route_id||'')
    update.onclick=()=>change(()=>getClient().from('ride_activities').update({route_id:link.value||null})
      .eq('user_id',user_id).eq('id',id).select('id'))
    const del=document.createElement('button')
    del.className='activityDelete'
    del.textContent='削除'
    del.onclick=()=>{
      if(!confirm('「'+name+'」の走行記録を削除しますか？ 計画ルート・イベント・アルバム・端末のファイルは残ります。'))return
      change(async()=>{
        const res=await getClient().from('ride_activities').delete().eq('user_id',user_id).eq('id',id).select('id')
        if(!res.error&&res.data?.length&&currentFile?.activityId===id)close()
        return res
      })
    }
    const sportTools=document.createElement('div')
    sportTools.className='sportTools'
    const edit=document.createElement('select')
    edit.className='sportEdit'
    edit.setAttribute('aria-label',name+' の種目')
    rideSports.options(edit,sport)
    const apply=document.createElement('button')
    apply.className='sportUpdate'
    apply.textContent='種目を変更'
    apply.disabled=true
    edit.onchange=()=>apply.disabled=edit.value===sport
    apply.onclick=()=>change(()=>getClient().from('ride_activities').update({sport:edit.value})
      .eq('user_id',user_id).eq('id',id).select('id'))
    sportTools.append(edit,apply)
    tools.append(link,update,del)
    if(route_id){
      const compare=document.createElement('button')
      compare.className='atlasCompare'
      compare.textContent='計画と実走を比較'
      compare.onclick=()=>atlas(record)
      row.append(card,compare,sportTools,tools)
    }else row.append(card,sportTools,tools)
    const album=document.createElement('button')
    album.className='makeRideCopy'
    album.textContent='イベントを作る'
    album.onclick=()=>makeRide(record)
    row.append(album)
    rows.append(row)
  }
  $('activityRefresh').onclick=()=>list()
  more.onclick=()=>list(true)
  return {list,reset}
}
