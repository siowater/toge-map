'use strict'
;(() => {
  const $=id=>document.getElementById(id)
  const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
  const label=document.createElement('small')
  label.id='storageLabel'
  $('length').before(label)
  $('activityVideo').onclick=()=>$('videoFile').click()
  const albumButton=document.createElement('button')
  albumButton.id='eventAlbumButton'
  albumButton.textContent='アルバム'
  albumButton.hidden=true
  $('photos').after(albumButton)
  let pageVersion=0,switching=false
  window.addEventListener('toge-route',({detail})=>{
    shareImages.reset()
    pageVersion++
    const event=!!detail?.eventId
    $('photos').hidden=event
    albumButton.hidden=!event
    albumButton.onclick=event?detail.openAlbum:null
    const activity=!!detail?.activityId
    const shared=!!detail&&!detail.save&&!activity
    $('activityVideo').hidden=!activity
    document.body.classList.toggle('activityMode',activity)
    document.body.classList.toggle('sharedMode',shared)
    label.textContent=detail?.eventId?'イベント・共同地点':activity?'走行記録・非公開':shared?'共有・閲覧用':detail?'クラウド':''
    if(!shared&&!switching&&location.hash.startsWith('#share='))history.replaceState(null,'',location.pathname)
  })

  // Only the fields used by the editor can travel between users.
  function clean(list){
    if(!Array.isArray(list))throw Error('地点の形式を確認してください。')
    const ids=new Set()
    return list.map(({id,name,lat,lon,d,type,comment})=>{
      if(typeof id!=='string'||!id||ids.has(id)||typeof name!=='string'||!name.trim()||
        !Number.isFinite(lat)||Math.abs(lat)>90||!Number.isFinite(lon)||Math.abs(lon)>180||
        !Number.isFinite(d)||d<0||typeof type!=='string'||!Object.hasOwn(spotKinds,type)||
        typeof comment!=='string')throw Error('地点の形式を確認してください。')
      ids.add(id)
      return {id,manual:true,name,lat,lon,d,type,comment}
    })
  }
  const local=async xml=>clean(await localSpotsFor(xml))

  async function receive(){
    if(!location.hash.startsWith('#share='))return
    const token=location.hash.slice(7), version=++pageVersion
    const cfg=window.togeCloud
    $('shareError').hidden=true
    try{
      if(!uuid.test(token)||!cfg?.enabled||!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(cfg.url))throw Error()
      notify('共有ルートを読み込み中…')
      const res=await fetch(cfg.url+'/rest/v1/route_shares?select=name,xml,spots,photo_count&limit=1',{
        headers:{apikey:cfg.publishableKey,'x-toge-share':token},credentials:'omit',
        cache:'no-store',referrerPolicy:'no-referrer',redirect:'error'
      })
      if(!res.ok)throw Error()
      const [record]=await res.json()
      if(version!==pageVersion)return
      if(!record||typeof record.name!=='string'||typeof record.xml!=='string'||/<!DOCTYPE/i.test(record.xml))throw Error()
      window.routeLibrary.open({name:record.name,xml:record.xml,spotCloud:{items:clean(record.spots)}})
      shareImages.show(cfg,token,record.photo_count)
    }catch{
      if(version!==pageVersion)return
      $('toast').hidden=true
      $('shareError').hidden=false
    }
  }
  $('shareDismiss').onclick=()=>{
    $('shareError').hidden=true
    history.replaceState(null,'',location.pathname)
  }
  window.addEventListener('hashchange',()=>{
    shareImages.reset()
    pageVersion++
    $('shareError').hidden=true
    if(document.body.classList.contains('sharedMode')){
      switching=true
      try{demo()}finally{switching=false}
    }
    if(location.hash.startsWith('#share='))receive()
  })
  receive()

  function manager(client,owner){
    const dialog=$('sharePanel'),state=$('shareState'),url=$('shareUrl')
    let active
    const valid=ctx=>ctx&&active===ctx&&dialog.open&&ctx.record.user_id===owner()
    function display(ctx,token,count=0){
      if(!valid(ctx))return
      if(token&&!uuid.test(token))throw Error()
      shareImages.clearPicker()
      ctx.token=token
      if(!token){
        const {record}=ctx
        let waypoints=[]
        const track=parseRoute(record.xml,items=>{waypoints=items})
        ctx.xml=writeGpx(track,waypoints,record.name)
        ctx.items=clean(record.spots||[])
        $('shareCount').textContent='手動地点 '+ctx.items.length+'件・ファイル内の地点 '+waypoints.length+'件'
        ctx.selected=shareImages.start(client,record.user_id,()=>valid(ctx)&&!ctx.token)
      }
      url.value=token?location.origin+location.pathname+'#share='+token:''
      $('shareReady').hidden=!token
      $('createShare').hidden=!!token
      $('shareNotice').hidden=!!token
      state.textContent=token?(count?'写真 '+count+'枚。':'写真なし。')+'作成時点の内容です。更新するには共有を停止し、新しいリンクを作成してください。':''
    }
    function task(button,work){
      button.onclick=async()=>{
        const ctx=active
        if(!valid(ctx))return
        button.disabled=true
        const creating=button===$('createShare')
        if(creating)$('shareNotice').inert=true
        try{await work(ctx)}
        catch{if(valid(ctx))state.textContent='操作を完了できませんでした。閉じて共有状況を再確認してください。'}
        finally{button.disabled=false;if(creating)$('shareNotice').inert=false}
      }
    }
    task($('createShare'),async ctx=>{
      const {record}=ctx
      const snapshot={route_id:record.id,name:record.name,xml:ctx.xml,
        spots:ctx.items.map((p,i)=>({...p,id:'shared-'+i}))}
      const refs=ctx.selected()
      if(refs.length){
        if(!confirm('写真 '+refs.length+'枚とルートを、リンクを知る全員が閲覧・保存できます。顔や看板などの写り込みも確認しましたか？'))return
        snapshot.photo_refs=refs
      }
      const {data:latest,error:verifyError}=await client.from('ride_routes').select('id,spots_rev')
        .eq('id',record.id).eq('user_id',record.user_id)
      if(!valid(ctx))return
      if(verifyError||!latest)throw Error()
      if(!latest.some(r=>r.id===record.id&&r.spots_rev===ctx.rev)){
        state.textContent='コースまたは地点が変更されました。計画ルートの一覧を更新してください。'
        return
      }
      const {data,error}=await client.from('route_shares').insert(snapshot).select('token,photo_count')
      if(error||!data?.[0]?.token)throw Error()
      display(ctx,data[0].token,data[0].photo_count)
    })
    task($('stopShare'),async ctx=>{
      if(!confirm('このリンクでの新しい閲覧を停止しますか？ すでに開いた画面や保存済みのコピーは残ります。'))return
      const {data,error}=await client.from('route_shares').delete().eq('route_id',ctx.record.id).eq('token',ctx.token).select('token')
      if(error||!data?.length)throw Error()
      display(ctx,null)
      if(valid(ctx))state.textContent='共有を停止しました。以前のリンクは使えません。'
    })
    task($('copyShare'),async ctx=>{
      try{
        await navigator.clipboard.writeText(url.value)
        if(valid(ctx))state.textContent='リンクをコピーしました。LINEなどに貼り付けてください。'
      }catch{
        url.select()
        state.textContent='リンクを長押ししてコピーしてください。'
      }
    })
    $('sendShare').hidden=!navigator.share
    task($('sendShare'),async ctx=>{
      try{await navigator.share({title:'峠マップ',text:ctx.record.name,url:url.value})}
      catch(e){if(e.name!=='AbortError'&&valid(ctx))state.textContent='リンクをコピーして送ってください。'}
    })
    dialog.onclose=()=>{if(dialog.open)return;shareImages.clearPicker();active=null;url.value='';$('shareName').textContent=''}
    return async record=>{
      shareImages.clearPicker()
      const ctx=active={record,rev:record.spots_rev}
      $('shareName').textContent=record.name
      $('shareReady').hidden=$('createShare').hidden=$('shareNotice').hidden=true
      state.textContent='共有状況を確認中…'
      dialog.showModal()
      try{
        const {data,error}=await client.from('route_shares').select('token,photo_count').eq('route_id',record.id)
        if(!valid(ctx))return
        if(error||!data)throw Error()
        if(data.length)return display(ctx,data[0].token,data[0].photo_count)
        display(ctx,null)
      }catch{if(valid(ctx))state.textContent='共有状況を取得できませんでした。通信を確認してください。'}
    }
  }
  window.cloudPoints={clean,local,manager}
})()
