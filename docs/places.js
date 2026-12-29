'use strict'
;(() => {
  const modal=document.createElement('dialog')
  modal.id='myPlacesDialog'
  modal.className='spotPanel'
  modal.setAttribute('aria-labelledby','myPlaceTitle')
  modal.innerHTML=`
    <form method="dialog"><button>閉じる</button></form>
    <h2 id="myPlaceTitle">マイスポット</h2>
    <p>自分専用のクラウド地点です。コースの約100m以内にある地点を地図と断面図に表示します。マイスポットは共有リンクやGPXに含みません。元の手動地点は引き続き共有対象です。</p>
    <p>登録済みの手動地点を開くか、走行記録の地図で「＋ マイスポット」を押して追加できます。</p>
    <button id="reloadMyPlaces">更新</button>
    <p id="myPlacesStatus" role="status"></p>
    <div id="myPlacesList"></div>`
  document.body.append(modal)
  const list=modal.querySelector('#myPlacesList')
  const status=modal.querySelector('#myPlacesStatus')
  const reload=modal.querySelector('#reloadMyPlaces')
  let session=null, rows=[],generation=0,loaded=false
  const changed=()=>window.dispatchEvent(new Event('places-updated'))
  const same=(a,b)=>a.name===b.name&&a.lat===b.lat&&a.lon===b.lon&&a.type===b.type
  function render(){
    list.replaceChildren()
    for(const row of rows){
      const wrap=document.createElement('article')
      wrap.className='myPlaceItem'
      const info=document.createElement('div'),title=document.createElement('strong')
      const note=document.createElement('div'),coords=document.createElement('small')
      title.textContent=row.name
      note.textContent=row.comment
      coords.textContent=spotKinds[row.type]+'　'+row.lat.toFixed(5)+', '+row.lon.toFixed(5)
      info.append(title,note,coords)
      const button=document.createElement('button')
      button.className='deleteMyPlace'
      button.textContent='削除'
      button.onclick=async()=>{
        const current=session
        if(!current||!confirm('「'+row.name+'」をマイスポットから削除しますか？ 元のコース地点は残ります。'))return
        button.disabled=true
        try{
          const {error,data}=await current.client.from('ride_places').delete()
            .eq('user_id',current.uid).eq('id',row.id).select('id')
          if(current!==session)return
          if(error||!data?.length)throw Error()
          rows=rows.filter(item=>item.id!==row.id)
          changed()
          await refresh()
        }catch{
          if(current===session)status.textContent='削除を確認できません。更新してください。'
        }finally{button.disabled=false}
      }
      wrap.append(spotSymbol(row.type),info,button)
      list.append(wrap)
    }
  }
  async function refresh(){
    if(!session)return
    const {client,uid}=session, token=++generation, next=[]
    reload.disabled=true
    status.textContent='読み込み中…'
    try{
      for(let start=0;;start+=100){
        const {data,error}=await client.from('ride_places').select('id,user_id,name,type,lat,lon,comment,created_at')
          .eq('user_id',uid).order('created_at',{ascending:false}).order('id').range(start,start+99)
        if(token!==generation)return
        if(error||!data||data.some(r=>r.user_id!==uid||!Object.hasOwn(spotKinds,r.type)||
          !Number.isFinite(r.lat)||!Number.isFinite(r.lon)))throw Error()
        next.push(...data)
        if(data.length<100)break
      }
      rows=next
      loaded=true
      status.textContent=rows.length?rows.length+'件のマイスポット':'まだマイスポットがありません。'
      changed()
    }catch{
      if(token===generation)status.textContent='最新の地点を取得できません。通信を確認して更新してください。'
    }finally{
      if(token===generation){
        reload.disabled=false
        if(modal.open)render()
      }
    }
  }
  reload.onclick=refresh
  function setUser(client,uid){
    if((session?.uid||null)===uid)return
    generation++
    session=uid?{client,uid}:null
    rows=[]
    loaded=false
    reload.disabled=false
    modal.close()
    list.replaceChildren()
    status.textContent=''
    window.dispatchEvent(new Event('places-account'))
  }
  function show(){
    if(!session)return
    render()
    modal.showModal()
    refresh()
  }
  async function add({lat,lon,type,name,comment}){
    const current=session
    if(!current)return false
    const record={user_id:current.uid,lat,lon,type,name,comment:comment||''}
    const duplicate='同じマイスポットが登録されています。'
    if(rows.some(row=>same(row,record)))throw Error(duplicate)
    if(!confirm('「'+name+'」の位置・種類・コメントを自分専用のマイスポットに保存しますか？ コースの地点とは別に保存されます。'))return false
    const {error}=await current.client.from('ride_places').insert(record)
    if(current!==session)return false
    if(error)throw Error(error.code==='23505'?duplicate:'保存できません。通信状態をご確認ください。')
    loaded=false
    await refresh()
    return current===session
  }
  function nearby(track){
    if(!session)return []
    if(!loaded&&!reload.disabled)refresh()
    if(!rows.length)return []
    let west=180,east=-180,north=-90,south=90
    for(const p of track){
      west=Math.min(west,p.lon);east=Math.max(east,p.lon)
      north=Math.max(north,p.lat);south=Math.min(south,p.lat)
    }
    // A GPX gap places both endpoints at one chainage. at(d) returns only the first.
    const restarts=track.filter((p,i)=>i&&p.seg!==track[i-1].seg)
    const result=[]
    for(const row of rows){
      const margin=.001/Math.cos(row.lat*Math.PI/180)
      if(row.lat<south-.001||row.lat>north+.001||row.lon<west-margin||row.lon>east+margin)continue
      const d=spotDistance(track,row)
      if(distance(row,at(d))<=100||restarts.some(p=>p.d===d&&distance(row,p)<=100))result.push({...row,d,privatePlace:true})
    }
    return result
  }
  window.myPlaces={setUser,show,add,nearby,signedIn:()=>!!session}
})()
