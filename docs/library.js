;(() => {
  'use strict'
  let client, getOwner, session
  const modal=document.createElement('dialog')
  modal.id='photoLibrary'
  modal.setAttribute('aria-labelledby','libraryTitle')
  modal.innerHTML=`
    <div class="libHead"><button type="button">閉じる</button><h2 id="libraryTitle"></h2></div>
    <p role="status"></p><div class="libBody"></div>`
  const body=modal.querySelector('.libBody'),status=modal.querySelector('[role=status]')
  const title=modal.querySelector('h2')
  document.body.append(modal)
  window.setupPhotoLibrary=(c,owner)=>{ client=c; getOwner=owner }
  window.closePhotoLibrary=()=>{
    session=null
    clear()
    modal.close()
  }
  modal.querySelector('button').onclick=window.closePhotoLibrary
  modal.oncancel=e=>{ e.preventDefault(); window.closePhotoLibrary() }

  const files=['image.jpg','thumb.jpg']
  const path=(p,file)=>[p.author_id||p.owner_id,p.photo_id||p.id,'v1',file].join('/')
  const bucket=()=>client.storage.from('toge-photos-v2')
  // Membership may change between views. Recheck access even for the same image.
  const download=key=>bucket().download(key,{cacheNonce:crypto.randomUUID()},{cache:'no-store'})
  const urls=new Set()
  let watcher
  function clear(){
    watcher?.disconnect()
    body.replaceChildren()
    urls.forEach(url=>URL.revokeObjectURL(url))
    urls.clear()
    title.textContent=status.textContent=''
  }
  function node(parent,tag,text='',className=''){
    const el=document.createElement(tag)
    el.textContent=text
    el.className=className
    parent.append(el)
    return el
  }
  const note=text=>node(body,'p',text)
  function button(parent,label,action,style=''){
    const el=node(parent,'button',label,style)
    el.type='button'
    el.onclick=()=>run(action)
    return el
  }
  const valid=s=>s&&s===session&&s.owner===getOwner()
  function check(s){ if(!valid(s))throw Error('アカウントが変更されました。') }
  async function run(action){
    const s=session
    if(!valid(s)||s.busy)return
    s.busy=body.inert=true
    status.textContent='処理中…'
    try{
      const message=await action(s)
      if(valid(s))status.textContent=typeof message==='string'?message:''
    }catch(error){
      if(valid(s))status.textContent=error.message||'通信できませんでした。'
    }finally{
      if(valid(s))s.busy=body.inert=false
    }
  }
  function screen(s,label,back){
    check(s)
    clear()
    modal.scrollTop=0
    title.textContent=label
    if(back)button(body,'‹ 戻る',back)
  }
  async function request(s,query,message='処理できませんでした。通信状態と参加状況を確認して、もう一度お試しください。'){
    const {data,error}=await query
    check(s)
    if(error)throw Error(message)
    return data
  }
  function showBlob(image,blob){
    const url=URL.createObjectURL(blob)
    urls.add(url)
    image.src=url
  }
  function gallery(s,rows,open){
    if(!rows.length)return note('写真はまだありません。')
    const grid=node(body,'div','','libGrid')
    const records=new Map()
    watcher=new IntersectionObserver(entries=>{
      for(const {target,isIntersecting} of entries){
        if(!isIntersecting||!target.isConnected||!valid(s))continue
        watcher.unobserve(target)
        const record=records.get(target)
        request(s,download(path(record,files[1]))).then(blob=>{
          if(target.isConnected)showBlob(target,blob)
        }).catch(()=>{ target.alt='読込失敗' })
      }
    },{root:modal,rootMargin:'100px'})
    for(const p of rows){
      const tile=button(grid,'',()=>open(p))
      const image=node(tile,'img')
      image.alt='写真を開く'
      records.set(image,p)
      watcher.observe(image)
      if(p.comment)node(tile,'span',p.comment)
    }
  }
  function preview(s,p){
    const img=node(body,'img','','libPreview')
    img.alt='写真を読み込み中…'
    request(s,download(path(p,files[0]))).then(blob=>{
      if(img.isConnected){showBlob(img,blob);img.alt='写真'}
    }).catch(()=>{img.alt='写真を取得できませんでした。'})
  }
  window.openPhotoLibrary=(eventId=null,eventName='',isHost=false)=>{
    const owner=getOwner?.()
    if(!owner)return
    session={owner,eventId,eventName,canManage:!eventId||isHost,retries:new Map()}
    if(!modal.open)modal.showModal()
    run(index)
  }
  async function index(s){
    screen(s,s.eventId?s.eventName:'マイアルバム')
    note(s.eventId?'クラウド · このイベントの参加者のみ':'クラウド · 自分のみ')
    if(!s.eventId)button(body,'自分の写真',s=>vault(s),'libPrimary')
    if(s.canManage){
      const row=node(body,'div','','libRow')
      const name=node(row,'input')
      name.placeholder='アルバム名'
      name.maxLength=120
      name.setAttribute('aria-label',name.placeholder)
      button(row,'作成',async()=>{
        if(!name.value.trim())throw Error('アルバム名を入力してください。')
        const album=await request(s,client.from('photo_albums').insert({
          name:name.value.trim(),event_id:s.eventId,owner_id:s.owner
        }).select().single())
        await entries(s,album)
      })
    }
    let query=client.from('photo_albums').select('*')
    query=s.eventId?query.eq('event_id',s.eventId):query.is('event_id',null).eq('owner_id',s.owner)
    const albums=await request(s,query.order('created_at',{ascending:false}))
    if(!albums.length)note('アルバムはまだありません。')
    for(const a of albums)button(body,a.name,s=>entries(s,a),'libAlbum')
  }
  async function entries(s,a){
    screen(s,a.name,index)
    note(s.eventId?s.eventName+' · 参加者のみ':'個人アルバム · 自分のみ')
    const rows=await request(s,client.from('album_photos').select('*').eq('album_id',a.id).order('created_at',{ascending:false}))
    button(body,'自分の写真から選ぶ',s=>vault(s,a,rows),'libPrimary')
    gallery(s,rows,p=>{
      screen(s,a.name,s=>entries(s,a))
      preview(s,p)
      note(p.author_id===s.owner?'自分の投稿':'参加者の投稿')
      if(p.comment)note(p.comment)
      if(p.lat!=null)note('掲載位置　'+p.lat+', '+p.lon)
      if(p.author_id===s.owner||s.canManage)button(body,'このアルバムから外す',async()=>{
        if(!confirm('この掲載を外しますか？ 投稿者の写真は残ります。'))return
        await request(s,client.from('album_photos').delete().eq('album_id',a.id).eq('photo_id',p.photo_id).select().single())
        await entries(s,a)
      },'libDanger')
    })
    if(s.canManage)button(body,'アルバムを削除',async()=>{
      if(!confirm('「'+a.name+'」と掲載コメントを削除しますか？ 各自の写真は残ります。'))return
      await request(s,client.from('photo_albums').delete().eq('id',a.id).select().single())
      await index(s)
    },'libDanger')
  }
  function choose(s,a,p,back){
    screen(s,a.name,back)
    preview(s,p)
    note(s.eventId?'写真と以下の内容を参加者に見せます。顔や看板などの写り込みもご確認ください。':'自分だけが見られます。')
    const comment=node(body,'textarea')
    comment.placeholder='掲載コメント（任意）'
    comment.maxLength=800
    comment.setAttribute('aria-label',comment.placeholder)
    let location
    if(p.lat!=null&&p.lon!=null){
      const label=node(body,'label')
      location=node(label,'input')
      location.type='checkbox'
      label.append(' 撮影位置も掲載する（'+p.lat+', '+p.lon+'）')
    }
    button(body,'掲載する',async()=>{
      const include=location?.checked===true
      await request(s,client.from('album_photos').insert({
        album_id:a.id,photo_id:p.id,author_id:s.owner,comment:comment.value.trim(),
        lat:include?p.lat:null,lon:include?p.lon:null
      }),'掲載できませんでした。参加状況を確認してください。保管庫の写真は残っています。')
      await entries(s,a)
    },'libPrimary')
  }

  async function vault(s,a,posted=[]){
    const reload=()=>vault(s,a,posted)
    screen(s,'自分の写真',a?s=>entries(s,a):index)
    note('クラウド · 自分のみ。縮小した写真と撮影位置を保存します。原本は端末に残してください。')
    if(a)note('「'+a.name+'」に掲載する写真を選択。掲載済みの写真は除いています。')
    const input=node(body,'input')
    input.type='file'
    input.accept='image/*'
    input.hidden=true
    button(body,'写真を保存',()=>input.click(),'libPrimary')
    input.onchange=()=>{
      const file=input.files[0]
      input.value=''
      if(!file||!valid(s))return
      run(async()=>{
        const {blob,thumb,lat,lon}=await window.preparePhoto(file)
        const small=await (await fetch(thumb)).blob()
        check(s)
        if(blob.size>1572864)throw Error('縮小後の写真が1.5MBを超えています。')
        const p={id:crypto.randomUUID(),owner_id:s.owner,lat,lon,bytes:blob.size,thumb_bytes:small.size,status:'pending'}
        s.retries.set(p.id,[blob,small])
        try{
          await request(s,client.from('personal_photos').insert(p))
          await finish(s,p)
        }finally{
          if(valid(s))await reload()
        }
        return a?'保存しました。写真を選んで掲載してください。':'自分の写真に保存しました。'
      })
    }
    const all=await request(s,client.from('personal_photos').select('*').eq('owner_id',s.owner).order('created_at',{ascending:false}))
    for(const p of all.filter(p=>p.status!=='ready')){
      const deleting=p.status==='deleting'
      note((deleting?'削除未完了':'保存未完了')+' · '+new Date(p.created_at).toLocaleString('ja-JP'))
      if(!deleting)button(body,'保存を再試行',async()=>{await finish(s,p);await reload()})
      button(body,deleting?'削除を再試行':'未完了の写真を破棄',()=>remove(s,p,reload),'libDanger')
    }
    const used=new Set(posted.map(p=>p.photo_id))
    gallery(s,all.filter(p=>p.status==='ready'&&!used.has(p.id)),p=>{
      if(a)return choose(s,a,p,reload)
      screen(s,'自分の写真',reload)
      preview(s,p)
      note('保存日　'+new Date(p.created_at).toLocaleString('ja-JP'))
      if(p.lat!=null)note('撮影位置　'+p.lat+', '+p.lon)
      button(body,'自分の写真から削除',()=>remove(s,p,reload),'libDanger')
    })
  }
  async function finish(s,p){
    const retry=s.retries.get(p.id)
    const sizes=[p.bytes,p.thumb_bytes]
    for(const [i,file] of files.entries()){
      check(s)
      const key=path(p,file)
      // Never overwrite an existing object when resuming an interrupted upload.
      if(retry){
        await bucket().upload(key,retry[i],{contentType:'image/jpeg',cacheControl:'0',upsert:false})
        check(s)
      }
      const blob=await request(s,download(key),retry?
        '写真を確認できませんでした。保存を再試行してください。':
        '画像が見つかりません。未完了の写真を破棄し、端末から選び直してください。')
      const url=URL.createObjectURL(blob)
      try{
        const img=new Image()
        img.src=url
        await img.decode()
        if(blob.type!=='image/jpeg'||blob.size!==sizes[i]||
          Math.max(img.naturalWidth,img.naturalHeight)>(i?160:1280))throw Error()
      }catch{throw Error('画像を確認できません。保存をやり直してください。')}
      finally{URL.revokeObjectURL(url)}
    }
    check(s)
    await request(s,client.from('personal_photos').update({status:'ready'}).eq('id',p.id)
      .eq('status','pending').select().single())
    s.retries.delete(p.id)
  }
  async function remove(s,p,reload){
    if(p.status!=='deleting'){
      let message='保存途中の写真を破棄しますか？'
      if(p.status==='ready'){
        const rows=await request(s,client.from('album_photos').select('album_id').eq('photo_id',p.id))
        message='クラウドからこの写真と全掲載（'+rows.length+'件）を削除しますか？ 元に戻せません。端末の原本は残ります。'
      }
      if(!confirm(message))return
      await request(s,client.from('personal_photos').update({status:'deleting'}).eq('id',p.id)
        .eq('status',p.status).select().single())
    }
    s.retries.delete(p.id)
    const message='削除が完了していません。削除を再試行してください。'
    try{
      await request(s,bucket().remove(files.map(file=>path(p,file))),message)
      await request(s,client.from('personal_photos').delete().eq('id',p.id)
        .eq('status','deleting').select().single(),message)
    }finally{if(valid(s))await reload()}
  }
})()
