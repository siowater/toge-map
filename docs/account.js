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
    <div id="accountTabs" hidden><button id="localTab">この端末</button><button id="cloudTab">クラウド</button></div>
    <div id="cloudShelf" hidden>
      <div class="cloudInfo"><strong>自分のルート</strong><button id="cloudRefresh">更新</button></div>
      <p>クラウドに登録した日付を表示します。手動地点や写真は端末に残ります。</p>
      <input id="cloudQuery" type="search" placeholder="クラウドの全ルートを名前で検索" aria-label="クラウドのルート名">
      <div id="cloudRows"></div><button id="cloudMore" hidden>さらに読み込む</button>
    </div>`
  const action=$('accountAction'),rows=$('cloudRows'),more=$('cloudMore')
  const query=$('cloudQuery')
  let client,owner=null,version=0,offset=0,opening=false,searchTimer
  const status=t=>$('accountState').textContent=t
  const uploads=()=>document.querySelectorAll('#localList .cloudUpload').forEach(btn=>btn.hidden=!owner)
  window.addEventListener('routes-refreshed',uploads)
  function tab(cloud){
    $('localShelf').hidden=cloud
    $('cloudShelf').hidden=!cloud
    $('localTab').setAttribute('aria-pressed',!cloud)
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
  function append(record){
    const row=document.createElement('div')
    row.className='cloudRow'
    const file={name:record.name,xml:record.xml,createdAt:record.created_at}
    const card=routeCard(file)
    card.onclick=()=>{
      try{
        window.routeLibrary.open(file)
        opening=file
      }catch{ status('ルートを読み込めませんでした。') }
    }
    const del=document.createElement('button')
    del.textContent='削除'
    del.className='cloudDelete'
    del.onclick=async()=>{
      if(!owner||!confirm('「'+file.name+'」をクラウドから削除しますか？ この端末の保存分には影響しません。'))return
      del.disabled=true
      const token=version
      const {error,data}=await client.from('ride_routes').delete().eq('user_id',owner).eq('id',record.id).select('id')
      if(token!==version)return
      del.disabled=false
      if(error||!data?.length)return status('削除できませんでした。更新して確認してください。')
      await list()
    }
    row.append(card,del)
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
    const request=client.from('ride_routes').select('id,user_id,name,xml,created_at').eq('user_id',uid)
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
    if(!confirm($('accountName').textContent+' に「'+file.name+'」をコピーします。位置・時刻などを含む元ファイル全体が送信されます。よろしいですか？'))return
    btn.disabled=true
    status('クラウドへコピー中…')
    // Bind the request to the confirmed account, even if a different tab signs in.
    const {error}=await client.from('ride_routes').insert({name:file.name,xml:file.xml,user_id:uid})
    btn.disabled=false
    if(uid!==owner)return
    if(error)return status(error.code==='23505'?'同名のファイルがあり、上書きしていません。':'保存できません。通信とファイルサイズをご確認ください。')
    await list()
  })
  function sessionChanged(session){
    const user=session?.user
    if(owner!==(user?.id||null)){
      if(opening && currentFile===opening){
        demo()
        const save=document.querySelector('#routes .store')
        save.disabled=true
        save.textContent='GPX / KML を開くと保存できます'
      }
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
