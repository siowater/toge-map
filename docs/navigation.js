'use strict'
;(() => {
  const $=id=>document.getElementById(id)
  const routes=$('routes'), album=$('photoLibrary')
  // The active modal owns the navigation so it stays accessible in the dialog top layer.
  const tabs={
    route:['ルート','M5 15a3 3 0 1 0 .01 0M19 3a3 3 0 1 0 .01 0M8 18h8a3 3 0 0 0 0-6H8a3 3 0 0 1 0-6h8'],
    atlas:['走破地図','M2 5L9 2 15 5 22 2V19L15 22 9 19 2 22ZM9 2V19M15 5V22'],
    records:['記録','M4 20V11M10 20V4M16 20V14M21 20V8'],
    album:['アルバム','M3 3H21V21H3ZM3 17l6-6 4 4 3-3 5 5M15 8h.3'],
    team:['チーム','M8 4a3.5 3.5 0 1 0 .01 0M2 21V18Q2 14 8 14T14 18V21M16 4a3.5 3.5 0 0 1 0 7M17 14Q22 14 22 18V21']
  }
  const guestCopy={
    atlas:'走行記録を地図に重ねて、走った道を年や種目ごとに振り返れます。',
    records:'走った日のGPX・FIT・ZIPをまとめて取り込み、記録を端末間で共有できます。',
    album:'自分の写真をクラウドに保存して、アルバムにまとめられます。',
    team:'イベントを作成して、参加者とコースや地点、写真を共有できます。'
  }
  const nav=document.createElement('nav')
  nav.id='mainNav'
  nav.className='appNav'
  nav.setAttribute('aria-label','メインメニュー')
  for(const [key,[name,path]] of Object.entries(tabs)){
    const button=document.createElement('button')
    button.type='button'
    button.dataset.tab=key
    button.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+path+'"/></svg>'+name
    button.onclick=()=>navigate(key)
    nav.append(button)
  }
  const accountIcon=$('saved').querySelector('svg')
  function profileButton(){
    const button=document.createElement('button')
    button.className='navProfile'
    button.setAttribute('aria-label','マイページ')
    button.title='マイページ'
    button.append(accountIcon.cloneNode(true))
    button.onclick=()=>navigate('account')
    return button
  }
  routes.querySelector('.libraryTop').append(profileButton())
  album.querySelector('.libHead').prepend(profileButton())
  const gate=document.createElement('div')
  gate.id='navGuest'
  gate.hidden=true
  gate.innerHTML='<strong></strong><p></p><button type="button">端末のルートを開く</button>'
  gate.querySelector('button').onclick=()=>navigate('account')
  $('accountHost').before(gate)

  let active='route',host=null
  const signedIn=()=>!!$('accountTabs')&&!$('accountTabs').hidden
  function mark(tab){
    active=tab
    for(const button of nav.children){
      if(button.dataset.tab===tab)button.setAttribute('aria-current','page')
      else button.removeAttribute('aria-current')
    }
  }
  function reset(){
    if(!host)return
    delete host.dataset.screen
    delete host.dataset.guest
    host=null
    gate.hidden=true
    $('route-title').textContent='マイページ'
    window.syncShelfView?.()
    document.body.append(nav)
    mark('route')
  }
  function attach(dialog,tab){
    host=dialog
    dialog.dataset.screen=tab
    dialog.append(nav)
    mark(tab)
    dialog.scrollTop=0
    if(dialog===routes){
      $('route-title').textContent=tab==='records'?'走行記録':tabs[tab][0]
      window.syncShelfView?.()
    }
  }
  function closed(e){
    if(host===e.target&&!host.open)reset()
  }
  routes.addEventListener('close',closed)
  album.addEventListener('close',closed)
  function canLeave(){
    if(host===routes&&$('bulkStop')&&!$('bulkStop').hidden){
      if(!confirm('取り込みを中断して画面を切り替えますか？ 保存済みの記録は残ります。'))return false
      $('bulkStop').click()
    }
    if(host===album){
      if(album.querySelector('.libBody').inert)return false
      if([...album.querySelectorAll('textarea,input:not([type])')].some(el=>el.value.trim())&&
        !confirm('入力中の内容を破棄して移動しますか？'))return false
    }
    return true
  }
  // Guard only user-initiated exits from a tab, before the library's own handlers.
  function guardExit(e){
    if(host!==e.target.closest('dialog')||canLeave())return
    e.preventDefault()
    e.stopImmediatePropagation()
  }
  routes.querySelector('.libraryTop form').addEventListener('submit',guardExit,true)
  album.querySelector('.libHead button:not(.navProfile)').addEventListener('click',guardExit,true)
  routes.addEventListener('cancel',guardExit,true)
  album.addEventListener('cancel',guardExit,true)
  function leave(){
    if(!host)return true
    if(!canLeave())return false
    const prev=host
    reset()
    if(prev===routes)routes.close()
    else if(prev===album)window.closePhotoLibrary()
    else prev.querySelector('#atlasClose')?.click()
    return true
  }
  function guest(tab){
    routes.dataset.guest='true'
    gate.querySelector('strong').textContent=$('accountAction')?'ログインして使う':'クラウドに接続できません'
    gate.querySelector('p').textContent=guestCopy[tab]
    gate.hidden=false
    attach(routes,tab)
    routes.showModal()
  }
  function navigate(tab,force=false){
    if(active===tab&&!force){
      if(host)host.scrollTop=0
      return
    }
    if(!leave())return
    if(tab==='route')return
    if(tab==='account'){
      $('saved').click()
      return
    }
    if(!signedIn())return guest(tab)
    if(tab==='atlas'){
      $('atlasOpen').click()
      const atlas=$('atlasDialog')
      if(!atlas)return
      atlas.addEventListener('close',closed,{once:true})
      atlas.querySelector('.atlasHead').append(profileButton())
      attach(atlas,tab)
    }else if(tab==='album'){
      $('myAlbumsButton').click()
      if(album.open)attach(album,tab)
    }else{
      attach(routes,tab)
      routes.showModal()
      $(tab==='records'?'activityTab':'teamTab').click()
    }
  }
  // Preserve the destination when signing in from a specific tab.
  const pendingKey='toge.nav.destination'
  const callback=new URL(location.href).searchParams.has('code')
  $('accountAction')?.addEventListener('click',()=>{
    try{
      if(!signedIn()&&host===routes)sessionStorage.setItem(pendingKey,active)
      else sessionStorage.removeItem(pendingKey)
    }catch{}
  })
  let resuming=callback
  window.addEventListener('toge-session',({detail:loggedIn})=>{
    let next
    if(loggedIn&&host===routes&&routes.dataset.guest)next=active
    if(loggedIn&&resuming){
      resuming=false
      try{next=sessionStorage.getItem(pendingKey)}catch{}
    }
    if(loggedIn)try{sessionStorage.removeItem(pendingKey)}catch{}
    if(loggedIn&&Object.hasOwn(guestCopy,next)){
      setTimeout(()=>{
        if(!signedIn()||!routes.open||host&&active!==next)return
        if(!host)routes.close()
        navigate(next,true)
      },0)
    }
    if(!loggedIn&&host&&!host.dataset.guest){
      const previous=host
      reset()
      if(previous.open)previous.close()
    }
  })
  $('teamTab')?.addEventListener('click',()=>{
    if(host===routes&&!routes.dataset.guest&&active==='records')attach(routes,'team')
  })
  $('routePicker').onclick=()=>{
    $('saved').click()
    if(signedIn())$(currentFile?.spotCloud?.routeId?'cloudTab':'localTab').click()
  }
  window.addEventListener('toge-route',({detail})=>{
    $('quickShare').hidden=!detail?.share
    $('quickShare').onclick=detail?.share||null
  })
  document.body.append(nav)
  mark('route')
})()
