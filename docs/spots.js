'use strict'
const spotKinds={
  note:'メモ',photo:'撮影ポイント',meeting:'集合場所',meal:'食事場所',
  drink:'自販機',shop:'コンビニ',toilet:'トイレ',warning:'注意・通行止め'
}
const autoKinds=['drink','shop','toilet']
const spotPaths={
  photo:'M3 7h4l2-3h6l2 3h4v13H3z M16 13a4 4 0 1 1-8 0 4 4 0 1 1 8 0 M18 10h.1',
  meeting:'M11 8a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0 M1.5 20v-1a6 5 0 0 1 12 0v1 M15 5a3.5 3.5 0 1 1 0 7 M17 14a6 5 0 0 1 5 5v1',
  meal:'M3 3v6a4 4 0 0 0 8 0V3 M7 3v18 M20 3q-5 3-5 11h5 M20 3v18',
  warning:'M12 3L1.5 21h21z M12 10v5 M12 18v.1',
  drink:'M6 2h12v20H6z M9 6h1v5H9z M14 6h1v5h-1z M9 18h6 M14 14h1',
  shop:'M3 10l2-6h14l2 6M3 10q3 5 6 0 3 5 6 0 3 5 6 0M5 13v7h14v-7M10 20v-5h4v5',
  toilet:'M7 4a1 1 0 1 0 .01 0M17 4a1 1 0 1 0 .01 0M4 14V8h6v6M7 9v12M17 8l-4 8h8zM17 16v5',
  note:'M3 4h18v13H10l-5 4v-4H3zM7 9h10M7 13h6'
}
function spotSymbol(kind){
  const node=document.createElement('span')
  node.className='spotSymbol '+kind
  node.innerHTML='<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="'+spotPaths[kind]+'"/></svg>'
  return node
}
window.spotButton=item=>{
  if(item.isPhoto){
    const btn=document.createElement('button')
    btn.type='button'
    btn.className='spotPin photoPin'
    const img=document.createElement('img')
    img.src=item.thumb
    img.alt='写真 '+item.name
    btn.append(img)
    return btn
  }
  const b=document.createElement('button')
  b.type='button'
  b.className='spotPin'+(item.manual?' personal':'')
  b.title=spotKinds[item.type]+' '+item.name+' '+(item.d/1000).toFixed(2)+' km'
  b.setAttribute('aria-label',b.title)
  b.append(spotSymbol(item.type))
  return b
}
async function localSpotKey(points){
  const coords=new Float64Array(points.length*3)
  points.forEach((p,i)=>{coords[3*i]=p.lat;coords[3*i+1]=p.lon;coords[3*i+2]=p.seg})
  const digest=await crypto.subtle.digest('SHA-256',coords)
  return 'toge.spots.v1.'+Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('')
}
window.localSpotsFor=async xml=>{
  const key=await localSpotKey(parseRoute(xml))
  return JSON.parse(localStorage.getItem(key)||'[]')
}
function createSpots(map,chart,focusPoint,onItems=()=>{}){
  const $=id=>document.getElementById(id)
  const panel=$('placesPanel'),editor=$('spotEditor'),search=$('lookup')
  let route,manual=[],source=[],found=[],key,job,editing,picking=false
  let cloud=null,readOnly=false,saving=false
  const storageHint=$('pointForm').querySelector('p')
  const localHint=storageHint.textContent
  const active=new Set(autoKinds)
  let photos=[],onPhoto
  function setPhotos(list,open){
    photos=list
    onPhoto=open
    draw()
  }
  const counts={}
  const chain=p=>(p.d/1000).toFixed(2)+' km'
  const state=t=>$('searchState').textContent=t
  function count(view){
    return (shown,n,limit)=>{
      counts[view]={shown,n,limit}
      const entries=Object.entries(counts)
      const dense=entries.filter(([,v])=>v.n>v.limit).map(([k])=>k)
      $('density').textContent=picking?'地図をタップ':dense.length?dense.join('・')+'を拡大':entries.some(([,v])=>v.shown<v.n)?'近接地点を省略':''
      $('counts').textContent=entries.map(([k,v])=>k+' '+v.shown+'/'+v.n+'件（上限'+v.limit+'）').join('　')
    }
  }
  const osm=$('credit')
  function draw(){
    const signature=p=>JSON.stringify([p.lat,p.lon,p.type,p.name])
    const owned=new Set(manual.map(signature))
    const all=[...manual,...source.filter(p=>!owned.has(signature(p))),...found]
    onItems(all)
    const items=all.filter(p=>p.manual||p.imported||active.has(p.type)).sort((x,y)=>x.d-y.d)
    $('spotStrip').hidden=!items.length&&!photos.length
    $('spotTotal').textContent=items.length
    osm.hidden=$('badge').hidden&&!found.length
    osm.textContent='© OpenStreetMap contributors'
    const priority=[...items].sort((a,b)=>Number(b.manual)-Number(a.manual)||Object.keys(spotKinds).indexOf(a.type)-Object.keys(spotKinds).indexOf(b.type))
    priority.unshift(...photos)
    map.setSpots(priority,select,count('地図'))
    chart.setSpots(priority,select,count('断面図'))
    const list=$('placeList')
    list.replaceChildren()
    for(const p of items){
      const row=document.createElement('button')
      const label=document.createElement('span'),dist=document.createElement('small')
      label.textContent=(p.manual?'★ ':'')+p.name
      dist.textContent=p.offRoute?'コース外':chain(p)
      row.append(spotSymbol(p.type),label,dist)
      row.onclick=()=>select(p)
      list.append(row)
    }
    for(const btn of $('categories').children){
      const kind=btn.dataset.kind
      btn.setAttribute('aria-pressed',active.has(kind))
      btn.lastChild.textContent=spotKinds[kind]+' '+found.filter(p=>p.type===kind).length
    }
  }
  for(const [kind,label] of Object.entries(spotKinds)){
    $('pointType').add(new Option(label,kind))
    if(!autoKinds.includes(kind))continue
    const btn=document.createElement('button')
    btn.dataset.kind=kind
    btn.append(spotSymbol(kind),document.createTextNode(label))
    btn.onclick=()=>{if(active.has(kind))active.delete(kind);else active.add(kind);draw()}
    $('categories').append(btn)
  }
  function previewKind(){
    const type=$('pointType').value
    $('kindPreview').replaceChildren(spotSymbol(type),document.createTextNode(spotKinds[type]))
  }
  $('pointType').onchange=previewKind
  function pick(enable){
    if(enable&&(readOnly||saving))return
    picking=enable
    $('addSpot').textContent=enable?'取消':'＋ 地点追加'
    map.pickSpot(enable?pos=>{
      pick(false)
      select({...pos,d:spotDistance(route,pos),type:'note',name:'',comment:'',manual:true})
    }:null)
    draw()
  }
  $('addSpot').onclick=()=>pick(!picking)
  $('places').onclick=()=>{pick(false);panel.showModal()}
  function select(p){
    if(saving)return
    if(p.isPhoto){onPhoto(p);return}
    panel.close()
    if(picking)pick(false)
    editing=p
    focusPoint(p)
    const editable=p.manual&&!readOnly
    $('pointTitle').textContent=editable?(p.id?'地点を編集':'地点を追加'):spotKinds[p.type]
    $('chainage').textContent='最寄りのコース地点　'+chain(p)
    $('pointError').textContent=''
    $('pointForm').hidden=!editable
    $('pointInfo').hidden=editable
    if(p.offRoute)$('chainage').textContent='コースから100m以上離れた地点です'
    $('pointInfo').querySelector('b').textContent=p.name
    $('pointInfo').querySelector('p').textContent=p.comment||(p.manual?'共有された地点':p.imported?'GPX内の地点':'OpenStreetMap 登録地点')
    $('pointName').value=p.name
    $('pointType').value=p.type
    previewKind()
    $('pointNote').value=p.comment||''
    $('pointDelete').hidden=!p.id
    if(!editor.open)editor.showModal()
  }
  $('copyPoint').onclick=()=>{
    if(readOnly||saving)return
    const {lat,lon,d,type,name,comment,imported}=editing
    select({lat,lon,d,type,name,comment:imported?comment:'',manual:true,id:null})
  }
  function busy(value){
    saving=value
    $('pointForm').inert=value
    $('pointSave').disabled=$('pointDelete').disabled=value
    $('pointSave').textContent=value?'保存中…':'保存'
  }
  async function commit(next){
    if(readOnly||saving)return
    if(cloud){
      const target=route
      busy(true)
      $('pointError').textContent=''
      try{
        await cloud.save(next)
        if(route!==target)return
        manual=next
        editor.close()
        draw()
      }catch(error){
        if(route!==target)return
        $('pointError').textContent=error.message||'クラウドに保存できませんでした。'
        if(!editor.open)editor.showModal()
      }finally{
        if(route===target)busy(false)
      }
      return
    }
    try{
      if(!key)throw Error()
      if((localStorage.getItem(key)||'[]')!==JSON.stringify(manual)){
        $('pointError').textContent='別の画面で地点が更新されました。ルートを開き直してください。'
        return
      }
      localStorage.setItem(key,JSON.stringify(next))
    }catch{
      $('pointError').textContent='保存できません。ブラウザの保存設定や空き容量を確認してください。'
      return
    }
    manual=next
    editor.close()
    draw()
  }
  $('pointForm').onsubmit=e=>{
    e.preventDefault()
    const name=$('pointName').value.trim()
    if(!name){$('pointError').textContent='地点名を入力してください';return}
    const item={...editing,id:editing.id||'own-'+Date.now(),name,type:$('pointType').value,comment:$('pointNote').value.trim()}
    commit([...manual.filter(p=>p.id!==item.id),item])
  }
  $('pointDelete').onclick=()=>{
    if(confirm('この地点とコメントを削除しますか？'))commit(manual.filter(p=>p.id!==editing.id))
  }
  search.onclick=async()=>{
    if(job){job.abort();return}
    const task=new AbortController()
    job=task
    search.textContent='検索を中止'
    state('周辺施設を検索しています…')
    try{
      const result=await findSpots(route,task.signal)
      if(job!==task||task.signal.aborted)return
      found=result
      state(found.length+'件取得。未登録の施設は表示されません。')
      draw()
    }catch(e){
      if(task===job)state(task.signal.aborted?'検索を中止しました':e.message||'取得できませんでした')
    }finally{
      if(job===task){
        if(task.signal.aborted)state('検索を中止しました')
        job=null
        search.textContent='周辺施設を検索'
      }
    }
  }
  async function load(points,demo,waypoints=[],spotCloud=null){
    editor.close()
    panel.close()
    editing=null
    busy(false)
    cloud=spotCloud
    readOnly=!!cloud&&typeof cloud.save!=='function'
    $('addSpot').disabled=$('copyPoint').disabled=$('photos').disabled=readOnly
    storageHint.textContent=cloud?'地点とコメントはこのルートのクラウド保存先に反映されます。':localHint
    job?.abort()
    job=null
    search.textContent='周辺施設を検索'
    photos=[]
    route=points
    key=null
    manual=cloud?cloud.items:[]
    source=waypoints.map(p=>{
      const d=spotDistance(points,p)
      const offRoute=distance(p,at(d))>100
      return {...p,d,offRoute}
    })
    found=demo?window.demoSpots:[]
    state(found.length?'サンプル用の取得済みデータです。':'検索前です。手動登録した地点は常に一覧に残ります。')
    pick(false)
    album.reset()
    if(readOnly)return
    try{
      const routeKey=await localSpotKey(points)
      if(route!==points)return
      album.load(routeKey,points)
      if(cloud)return
      key=routeKey
      manual=JSON.parse(localStorage.getItem(key)||'[]')
      draw()
    }catch{
      if(route!==points)return
      key=null
      state(cloud?'この端末の写真を読み込めません。':'端末内の地点を読み込めません。ブラウザの設定をご確認ください。')
    }
  }
  window.addEventListener('toge-restored',()=>{
    if(!key)return
    manual=JSON.parse(localStorage.getItem(key)||'[]')
    draw()
  })
  return {load,select,setPhotos,cancelPick:()=>pick(false)}
}
