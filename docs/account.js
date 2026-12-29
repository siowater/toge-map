// The device library remains available even if the optional cloud service is offline.
;(() => {
  const $=id=>document.getElementById(id)
  const host=$('accountHost'), config=window.togeCloud
  if(!host)return
  if(config?.enabled!==true || !config.url || !config.publishableKey || location.protocol==='file:'){
    host.innerHTML='<details><summary>この端末に保存中 ・ クラウド未接続</summary><p>ログインと端末間の同期は無効です。他の端末へ移す場合は下の「データの引っ越し」を使ってください。</p></details>'
    return
  }
  if(!/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(config.url) ||
    !config.publishableKey.startsWith('sb_publishable_') || !window.isSecureContext){
    host.textContent='クラウドの接続設定を確認してください。この端末の一覧は利用できます。'
    return
  }
  host.innerHTML=`
    <div class="authBar"><span id="accountName">接続を確認中…</span><button id="accountAction" disabled>Googleでログイン</button></div>
    <p id="accountState" role="status"></p>
    <div id="accountTabs" hidden><button id="localTab">この端末</button><button id="cloudTab">計画ルート</button><button id="activityTab">走行記録</button></div>
    <button id="myPlacesButton" hidden>マイスポット</button><div id="activityShelf" hidden></div>
    <div id="cloudShelf" hidden>
      <div class="cloudInfo"><strong>自分の計画ルート</strong><button id="cloudRefresh">更新</button></div>
      <p>「この端末」でファイルを保存し、一覧の「計画ルートに保存」でクラウドへコピーできます。ここから開くと地点・コメントもクラウドに保存します。写真・動画は端末に残ります。</p>
      <input id="cloudQuery" type="search" placeholder="クラウドの全ルートを名前で検索" aria-label="クラウドのルート名">
      <div id="cloudRows"></div><button id="cloudMore" hidden>さらに読み込む</button>
    </div>`
  const action=$('accountAction'),rows=$('cloudRows'),more=$('cloudMore')
  const query=$('cloudQuery')
  let client,share,owner=null,version=0,offset=0,opening=false,searchTimer
  const status=t=>$('accountState').textContent=t
  const uploads=()=>document.querySelectorAll('#localList .cloudUpload').forEach(btn=>btn.hidden=!owner)
  window.addEventListener('routes-refreshed',uploads)
  const activities=createActivities(()=>client,()=>owner,status,file=>{
    routeLibrary.open(file)
    opening=file
  },closeCloudRoute)
  $('activityTab').onclick=()=>{
    if(!owner)return
    reset()
    tab(false,true)
    activities.list()
  }
  window.addEventListener('library-open',()=>{
    if(owner&&!$('activityShelf').hidden)activities.list()
  })
  function tab(cloud,activity=false){
    if(!activity)activities.reset()
    $('activityShelf').hidden=!activity
    $('activityTab').setAttribute('aria-pressed',activity)
    $('localShelf').hidden=cloud||activity
    $('cloudShelf').hidden=!cloud
    $('localTab').setAttribute('aria-pressed',!cloud&&!activity)
    $('cloudTab').setAttribute('aria-pressed',cloud)
    status('')
  }
  function reset(clearQuery=true){
    version++
    clearTimeout(searchTimer)
    rows.replaceChildren()
    more.hidden=true
    offset=0
    if(clearQuery)query.value=''
  }
  function closeCloudRoute(){
    demo()
    opening=false
    const save=document.querySelector('#routes .store')
    save.disabled=true
    save.textContent='GPX / KML を開くと保存できます'
  }
  async function savePoints(record,next){
    const uid=record.user_id
    if(!owner||owner!==uid||!record.spots_rev)throw Error('クラウドの一覧を更新して開き直してください。')
    const spots=cloudPoints.clean(next),spots_rev=crypto.randomUUID()
    const {error,data}=await client.from('ride_routes').update({spots,spots_rev})
      .eq('id',record.id).eq('user_id',uid).eq('spots_rev',record.spots_rev).select('spots_rev')
    if(error)throw Error('クラウドに保存できません。通信を確認して再度お試しください。')
    if(owner!==uid||data?.[0]?.spots_rev!==spots_rev)
      throw Error('別の画面で変更または削除されました。マイページの「更新」でルートを開き直してください。')
    Object.assign(record,{spots,spots_rev})
  }
  function append(record){
    const row=document.createElement('div')
    row.className='cloudRow'
    const file={planOwner:record.user_id,name:record.name,xml:record.xml,createdAt:record.created_at}
    const card=routeCard(file)
    card.onclick=()=>{
      try{
        file.spotCloud={routeId:record.id,items:cloudPoints.clean(record.spots??[]),save:async next=>{
          await savePoints(record,next)
          file.spotCloud.items=record.spots
          showCount()
        }}
        window.routeLibrary.open(file)
        opening=file
      }catch{ status('ルートを読み込めませんでした。') }
    }
    const tools=document.createElement('div')
    tools.className='cloudTools'
    const count=document.createElement('small')
    card.querySelector('.routeInfo').append(count)
    const showCount=()=>count.textContent='手動地点 '+(record.spots?.length||0)+'件'
    showCount()
    const send=document.createElement('button')
    send.className='shareRoute'
    send.textContent='共有'
    send.onclick=()=>share(record)
    const merge=document.createElement('button')
    merge.textContent='端末の地点を追加'
    merge.onclick=async()=>{
      merge.disabled=true
      try{
        const items=await cloudPoints.local(record.xml)
        if(owner!==record.user_id||!row.isConnected)return
        const previous=cloudPoints.clean(record.spots??[])
        const added=items.filter(p=>!previous.some(q=>p.id===q.id||
          (p.lat===q.lat&&p.lon===q.lon&&p.type===q.type&&p.name===q.name)))
        if(!added.length)return status('新しく追加できる地点はありません。同じ地点は上書きしません。')
        if(!confirm('「'+record.name+'」にこの端末の地点とコメントを'+added.length+'件追加しますか？ 既存の地点は上書きしません。'))return
        await savePoints(record,previous.concat(added))
        showCount()
        status('追加しました。クラウドのルートを開いて確認してください。')
        // A previously opened editor must not overwrite imported points.
        if(currentFile?.spotCloud?.routeId===record.id)card.click()
      }catch(e){status(e.message||'地点を取り込めませんでした。')}
      finally{merge.disabled=false}
    }
    const del=document.createElement('button')
    del.textContent='削除'
    del.className='cloudDelete'
    del.onclick=async()=>{
      if(!owner||!confirm('「'+file.name+'」をクラウドから削除しますか？ 地点・コメントと共有リンクも削除します。端末の保存分には影響しません。'))return
      del.disabled=true
      const token=version
      const {error,data}=await client.from('ride_routes').delete().eq('user_id',owner).eq('id',record.id).select('id')
      if(token!==version)return
      del.disabled=false
      if(error||!data?.length)return status('削除できませんでした。更新して確認してください。')
      if(currentFile?.spotCloud?.routeId===record.id)closeCloudRoute()
      await list()
    }
    tools.append(merge,send,del)
    row.append(card,tools)
    rows.append(row)
  }
  async function list(again=false){
    if(!owner)return
    if(!again)reset(false)
    tab(true)
    const token=++version
    const uid=owner
    more.hidden=true
    status('クラウドを読み込み中…')
    const term=query.value.trim()
    const request=client.from('ride_routes').select('id,user_id,name,xml,created_at,spots,spots_rev').eq('user_id',uid)
    // PostgREST treats * as a wildcard in ILIKE. Escape a literal substring for ~* instead.
    if(term)request.filter('name','imatch',term.replace(/[.*+?^$(){}|[\]\\]/g,'\\$&'))
    const {data,error}=await request.order('created_at',{ascending:false}).order('id').range(offset,offset+9)
    if(token!==version)return
    if(error||!data||data.some(row=>row.user_id!==uid)){
      more.hidden=!again
      return status('一覧を取得できません。通信とログイン状態を確認し、もう一度お試しください。')
    }
    for(const record of data)append(record)
    offset+=data.length
    more.hidden=data.length<10
    status(offset?'':term?'該当するルートがありません':'まだルートがありません。「この端末」からコピーできます。')
  }
  $('localTab').onclick=()=>{reset();tab(false)}
  $('cloudTab').onclick=$('cloudRefresh').onclick=()=>list()
  more.onclick=()=>list(true)
  function search(e){
    reset(false)
    status('')
    if(!e.isComposing)searchTimer=setTimeout(()=>list(),300)
  }
  query.oninput=query.oncompositionend=search
  $('localShelf').addEventListener('click',async e=>{
    const btn=e.target.closest('.cloudUpload')
    if(!btn||!owner)return
    const uid=owner
    const file=await routeLibrary.get(btn.dataset.name).catch(()=>null)
    if(uid!==owner)return
    if(!file)return status('端末のファイルを開けません。')
    let spots
    try{spots=await cloudPoints.local(file.xml)}
    catch{return status('端末の地点を読み込めないためコピーを中止しました。')}
    if(uid!==owner)return
    if(!confirm($('accountName').textContent+' に「'+file.name+'」を計画ルートとしてコピーします。位置・時刻などを含む元ファイル全体と、同じ経路の手動地点'+spots.length+'件・コメントが送信されます。よろしいですか？'))return
    btn.disabled=true
    status('クラウドへコピー中…')
    // Bind the request to the confirmed account, even if a different tab signs in.
    const {error}=await client.from('ride_routes').insert({name:file.name,xml:file.xml,user_id:uid,spots})
    btn.disabled=false
    if(uid!==owner)return
    if(error)return status(error.code==='23505'?'同名のファイルがあり、上書きしていません。地点は「計画ルート」から追加できます。':'保存できません。通信とファイルサイズをご確認ください。')
    await list()
  })
  $('myPlacesButton').onclick=()=>window.myPlaces.show()
  function sessionChanged(session){
    const user=session?.user
    if(owner!==(user?.id||null)){
      window.dispatchEvent(new Event('toge-user-change'))
      $('sharePanel').close()
      if(opening && currentFile===opening)closeCloudRoute()
      opening=false
      reset()
      tab(false)
    }
    owner=user?.id||null
    $('accountTabs').hidden=!owner
    $('accountName').textContent=owner?(user.email||'ログイン中'):'端末内のルートは自動送信されません'
    action.textContent=owner?'ログアウト':'Googleでログイン'
    action.disabled=false
    uploads()
    $('myPlacesButton').hidden=!owner
    window.myPlaces.setUser(client,owner)
  }
  action.onclick=async()=>{
    action.disabled=true
    try{
      if(owner){
        const {error}=await client.auth.signOut({scope:'local'})
        if(error)throw error
        sessionChanged(null)
      }else{
        if(currentFile&&!confirm('ログインすると開いているルートと動画が閉じます。未保存のルートは先にこの端末に保存してください。ログインに進みますか？'))return
        const redirectTo=location.origin+location.pathname
        const {error}=await client.auth.signInWithOAuth({provider:'google',options:{redirectTo}})
        if(error)throw error
      }
    }catch{ status('認証に失敗しました。接続と設定を確認してください。') }
    finally{ action.disabled=false }
  }
  const redirect=new URL(location.href)
  const fragment=new URLSearchParams(redirect.hash.slice(1))
  const params=[redirect.searchParams,fragment]
  const rejected=params.some(p=>['error','error_code','error_description'].some(k=>p.has(k)))
  const cancelled=params.some(p=>p.get('error')==='access_denied'||p.get('error_code')==='access_denied')
  const callback=rejected||redirect.searchParams.has('code')
  const message=cancelled?'Googleログインをキャンセルしました。':'Googleログインを完了できませんでした。元のブラウザで再度お試しください。'
  function cleanRedirect(){
    for(const key of ['code','state','error','error_code','error_description','error_uri'])redirect.searchParams.delete(key)
    redirect.hash=''
    history.replaceState(history.state,'',redirect.href)
  }
  if(callback){
    // Preserve a successful PKCE code until the SDK has exchanged it.
    if(rejected)cleanRedirect()
    if(!$('routes').open)$('saved').click()
    status(rejected?message:'ログインを確認中…')
  }
  const failed=()=>{
    if(callback)cleanRedirect()
    status(callback?message:'クラウドに接続できません。この端末の一覧は利用できます。')
    $('accountName').textContent='未接続'
  }
  const sdk=document.createElement('script')
  sdk.src='vendor/supabase.js'
  sdk.onerror=failed
  sdk.onload=async()=>{
    try{
      client=window.supabase.createClient(config.url,config.publishableKey,{
        auth:{flowType:'pkce',detectSessionInUrl:true,storageKey:'toge-account-'+new URL(config.url).hostname}
      })
      share=cloudPoints.manager(client,()=>owner)
      client.auth.onAuthStateChange((event,session)=>sessionChanged(session))
      const {data,error}=await client.auth.getSession()
      if(error)throw error
      sessionChanged(data.session)
      if(callback){
        cleanRedirect()
        if(rejected||!owner)status(message)
        else await list()
      }
    }catch{failed()}
  }
  document.head.append(sdk)
})()
