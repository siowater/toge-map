'use strict'
window.createTeamManager=function(client,owner){
  const $=id=>document.getElementById(id)
  const panel=$('teamPanel'),state=$('memberState'),list=$('memberList')
  const id=$('memberId'),add=$('memberAdd')
  let active
  const valid=ctx=>active===ctx&&panel.open&&ctx.owner_id===owner()
  const table=()=>client.from('event_members')
  async function refresh(ctx,message=''){
    list.replaceChildren()
    state.textContent='確認中…'
    const {data,error}=await table().select('member_id').eq('event_id',ctx.id)
    if(!valid(ctx))return
    if(error||!data){state.textContent='参加状況を確認できません。開き直してください。';return}
    state.textContent=message+' 参加者 '+data.length+'人'
    for(const {member_id} of data){
      const row=document.createElement('div'),remove=document.createElement('button')
      const label=document.createElement('span')
      label.textContent=member_id
      row.append(label)
      remove.textContent='解除'
      remove.setAttribute('aria-label',member_id+' の参加を解除')
      remove.onclick=async()=>{
        if(!valid(ctx)||!confirm(member_id+' の参加を解除しますか？ この人が掲載した写真はイベントから外れます。個人の写真と共同地点は残ります。'))return
        list.inert=add.disabled=true
        try{
          const res=await table().delete().eq('event_id',ctx.id).eq('member_id',member_id).select('member_id')
          if(valid(ctx))await refresh(ctx,res.error||!res.data?.length?'解除できませんでした。':'解除しました。')
        }finally{if(valid(ctx))list.inert=add.disabled=false}
      }
      row.append(remove)
      list.append(row)
    }
  }
  add.onclick=async()=>{
    const ctx=active,member_id=id.value.trim().toLowerCase()
    if(!ctx||!valid(ctx))return
    if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(member_id)||member_id===owner()){
      state.textContent='相手のメンバーIDを確認してください。'
      return
    }
    if(!confirm('「'+ctx.name+'」に '+member_id+' を追加しますか？ 参加者はイベントのコースと掲載写真を保存し、共同地点・コメントを編集できます。個人の元ファイルは共有されません。'))return
    list.inert=add.disabled=true
    try{
      const {error}=await table().insert({event_id:ctx.id,member_id})
      if(!valid(ctx))return
      if(error){state.textContent='登録できません。IDまたは登録済みの参加者を確認してください。';return}
      id.value=''
      await refresh(ctx,'追加しました。')
    }finally{if(valid(ctx))list.inert=add.disabled=false}
  }
  panel.onclose=()=>{
    if(panel.open)return
    active=null
    list.replaceChildren()
    id.value=state.textContent=$('teamRoute').textContent=''
  }
  return record=>{
    if(owner()!==record.owner_id)return
    active={id:record.id,name:record.name,owner_id:record.owner_id}
    list.inert=add.disabled=false
    id.value=''
    $('teamRoute').textContent=record.name
    panel.showModal()
    refresh(active)
  }
}

// Events never use a plan's id or the owner's source track.
function createEventRow(record,client,owner,manage,status,open,removed){
  const viewer=owner(),host=record.owner_id===viewer
  const row=document.createElement('div'),header=document.createElement('div'),tools=document.createElement('div')
  row.className='cloudRow'
  header.className='eventHeader'
  tools.className='cloudTools'
  row.append(header)
  const active=()=>viewer===owner()&&row.isConnected
  const states={planned:'予定',completed:'開催済み',cancelled:'中止'}
  header.textContent=(host?'主催':'参加')+' ・ '+(record.held_on||'開催日未定')
  if(host){
    const select=document.createElement('select')
    select.setAttribute('aria-label',record.name+' の開催状況')
    for(const [value,label] of Object.entries(states))select.add(new Option(label,value))
    select.value=record.status
    select.onchange=async()=>{
      if(!active())return
      select.disabled=true
      const next=select.value
      const {data,error}=await client.from('ride_events').update({status:next})
        .eq('id',record.id).eq('owner_id',viewer).eq('status',record.status).select('status')
      if(!active())return
      select.disabled=false
      if(error||data?.[0]?.status!==next){
        select.value=record.status
        status('開催状況を変更できません。「更新」で確認してください。')
      }else{
        record.status=next
        status('開催状況を変更しました。')
      }
    }
    header.append(select)
  }else header.append(states[record.status])
  if(record.xml){
    const file={name:record.name,xml:record.xml,createdAt:record.created_at}
    const card=routeCard(file),count=document.createElement('small')
    const showCount=()=>count.textContent='共同地点 '+record.spots.length+'件'
    card.querySelector('.routeInfo').append(count)
    showCount()
    card.onclick=()=>{
      if(!active())return
      try{
        const cloud=file.spotCloud={eventId:record.id,openAlbum:()=>{
          if(viewer===owner())window.openPhotoLibrary(record.id,record.name,host)
        },items:cloudPoints.clean(record.spots),save:async next=>{
          if(viewer!==owner()||!record.spots_rev)throw Error('イベントを開き直してください。')
          const spots=cloudPoints.clean(next),previous=record.spots_rev
          const {data,error}=await client.from('ride_events').update({spots})
            .eq('id',record.id).eq('spots_rev',previous).select('spots_rev')
          if(error)throw Error('保存できません。通信または参加状況を確認してください。')
          const revision=data?.[0]?.spots_rev
          // The DB leaves the revision unchanged for a no-op save. A stale filter returns no row.
          if(viewer!==owner()||!revision)
            throw Error('他の人の更新または参加状況の変更があります。「チーム」で更新して開き直してください。')
          record.spots_rev=revision
          cloud.items=record.spots=spots
          showCount()
        }}
        open(file)
      }catch{status('イベントのコースを開けませんでした。')}
    }
    row.append(card)
  }else{
    const label=document.createElement('strong')
    label.className='eventNoCourse routeName'
    label.textContent=record.name+' ・ コースなし'
    row.append(label)
  }
  function action(label,cls,fn){
    const button=document.createElement('button')
    button.className=cls
    button.textContent=label
    button.onclick=()=>{if(active())fn(button)}
    tools.append(button)
  }
  action('アルバム','eventAlbum',()=>{
    if(window.openPhotoLibrary)window.openPhotoLibrary(record.id,record.name,host)
    else status('アルバムを読み込めません。通信を確認し、ページを再読み込みしてください。')
  })
  if(host)action('参加者管理','teamManage',()=>manage(record))
  action(host?'イベント削除':'退出','cloudDelete',async button=>{
    const notice=host?'イベントのコースと共同地点を削除します。アルバムは自分専用に戻り、参加者の写真は掲載から外れます。各自の写真、元の計画と記録は残ります。':'このイベントに掲載した自分の写真は外れます。個人の写真と共同地点は残ります。'
    if(!confirm('「'+record.name+'」'+(host?'を削除':'から退出')+'しますか？ '+notice))return
    button.disabled=true
    const request=host?client.from('ride_events').delete().eq('id',record.id).eq('owner_id',viewer).select('id'):
      client.from('event_members').delete().eq('event_id',record.id).eq('member_id',viewer).select('member_id')
    const {data,error}=await request
    button.disabled=false
    if(viewer!==owner())return
    if(error||!data?.length){if(active())status('処理できませんでした。更新してください。');return}
    removed()
  })
  row.append(tools)
  return row
}
