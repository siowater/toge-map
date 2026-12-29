'use strict'
function createRideAtlas(getClient,getOwner){
  const {labels,colors}=window.rideSports
  const pens=[['ピンク','#ff006c'],['グリーン','#00ba59'],['ブルー','#005aff'],['オレンジ','#ff6400']]
  const date=new Intl.DateTimeFormat('ja-JP',{year:'numeric',month:'2-digit',day:'2-digit'})
  const km=m=>(m/1000).toLocaleString('ja-JP',{minimumFractionDigits:1,maximumFractionDigits:1})+' km'
  // Retain only projected lines. A gap in the input is never a road.
  function track(row,isPlan=false){
    let parts=row.preview
    if(!parts){
      const lines=[]
      let prev,line
      for(const p of parseRoute(row.xml)){
        if(prev===undefined||prev!==p.seg){
          line=[]
          lines.push(line)
          prev=p.seg
        }
        line.push([p.lon,p.lat])
      }
      parts=lines.filter(l=>l.length>1)
    }
    if(!parts.length)throw Error()
    const time=new Date(row.started_at)
    const dated=row.started_at&&Number.isFinite(+time)
    const sport=Object.hasOwn(labels,row.sport)?row.sport:'unknown'
    return {sport,id:row.id,name:row.name,meters:row.distance_m,isPlan,checked:true,
      year:dated?String(time.getFullYear()):'?',day:dated?date.format(time):'走行日不明',
      feature:new ol.Feature(new ol.geom.MultiLineString(parts).transform('EPSG:4326','EPSG:3857')),parts:parts.length}
  }
  const stroke=(color,width,zIndex)=>new ol.style.Style({zIndex,stroke:new ol.style.Stroke({color,width,lineJoin:'round',lineCap:'round'})})
  return function show(compare){
    const uid=getOwner(),client=getClient()
    if(!uid||compare&&compare.user_id!==uid||document.getElementById('atlasDialog'))return
    const dialog=document.createElement('dialog')
    dialog.id='atlasDialog'
    dialog.setAttribute('aria-labelledby','atlasTitle')
    dialog.innerHTML=`
      <div class="atlasHead">
        <div><strong id="atlasTitle">${compare?'計画と実走を比較':'走った道'}</strong><span>自分のみ</span>
          <div id="atlasSummary" aria-live="polite"></div>
        </div>
        ${compare?'':'<button id="atlasBySport" aria-pressed="false" aria-controls="atlasSports" disabled>種目別</button>'}
        <button id="atlasClose">閉じる</button>
      </div>
      <div class="atlasStage">
        <div id="atlasMap" tabindex="0" aria-label="走行記録の地図"></div>
        <div class="atlasZoom"><button id="atlasPlus" aria-label="拡大">＋</button><button id="atlasMinus" aria-label="縮小">−</button><button id="atlasFit">全体</button></div>
        <div class="atlasNotice"><span id="atlasStatus" role="status"></span><button id="atlasRetry" hidden>再試行</button></div>
      </div>
      <div id="atlasPanel" hidden>
        <div class="atlasPick">
          <select id="atlasYear" aria-label="走行年"><option value="">全期間</option></select>
          <button id="atlasAll">全選択</button><button id="atlasNone">全解除</button>
        </div>
        <div id="atlasRows"></div>
      </div>
      <div class="atlasFoot">
        ${compare?`<button id="atlasPlan" aria-pressed="true">計画</button><button id="atlasRide" aria-pressed="true">実走</button>`:
        `<div id="atlasSports" role="group" aria-label="表示する種目" hidden></div>
         <div id="atlasPens" role="group" aria-label="蛍光ペンの色"></div><button id="atlasFilters" aria-controls="atlasPanel" aria-expanded="false">記録を選ぶ</button>`}
      </div>
      <div id="atlasHint">${compare?'ボタンで表示を切り替えられます':'何度も走った道ほど濃くなります'}</div>`
    document.body.append(dialog)
    const $=id=>dialog.querySelector('#atlas'+id)
    const mapHost=$('Map'),summary=$('Summary'),status=$('Status'),year=$('Year'),rows=$('Rows')
    dialog.showModal()
    const source=new ol.source.Vector({wrapX:false,overlaps:true})
    const view=new ol.View({center:ol.proj.fromLonLat([138,36]),zoom:5,minZoom:2,maxZoom:19,enableRotation:false})
    const map=new ol.Map({target:mapHost,view,
      layers:[new ol.layer.Tile({opacity:.78,source:new ol.source.XYZ({
        url:'https://cyberjapandata.gsi.go.jp/xyz/std/{z}/{x}/{y}.png',maxZoom:18,
        attributions:'出典 <a href="https://maps.gsi.go.jp/development/ichiran.html" target="_blank" rel="noopener">地理院タイル</a>'
      })}),new ol.layer.Vector({source})],
      controls:[new ol.control.Attribution({collapsible:false})]})
    let tracks=[],ink=pens[0][1],skipped=0,controller
    try{
      const last=localStorage.getItem('toge.highlighter')
      if(pens.some(([,color])=>color===last))ink=last
    }catch{}
    function close(){
      controller?.abort()
      window.removeEventListener('toge-user-change',close)
      map.setTarget(undefined)
      map.dispose()
      tracks=[]
      dialog.close()
      dialog.remove()
    }
    $('Close').onclick=close
    dialog.oncancel=e=>{e.preventDefault();close()}
    window.addEventListener('toge-user-change',close)
    function fit(){
      map.updateSize()
      if(!source.isEmpty())view.fit(source.getExtent(),{padding:[38,62,38,28],maxZoom:17})
    }
    $('Fit').onclick=fit
    $('Plus').onclick=()=>view.setZoom(view.getZoom()+1)
    $('Minus').onclick=()=>view.setZoom(view.getZoom()-1)
    const sportButtons=new Map()
    const enabled=new Set(Object.keys(labels))
    let bySport=false
    const period=t=>!year.value||t.year===year.value
    const included=t=>period(t)&&(!bySport||enabled.has(t.sport))
    const lineColor=t=>bySport?colors[t.sport]+'ba':ink+'90'
    function recolor(){
      for(const t of tracks)t.feature.getStyle().getStroke().setColor(lineColor(t))
      source.changed()
    }
    function legend(){
      const totals=new Map()
      for(const t of tracks){
        if(!period(t)||!t.checked)continue
        const stat=totals.get(t.sport)||{count:0,meters:0}
        stat.count++
        stat.meters+=t.meters
        totals.set(t.sport,stat)
      }
      for(const [sport,button] of sportButtons){
        const {count,meters}=totals.get(sport)||{count:0,meters:0}
        button.setAttribute('aria-pressed',enabled.has(sport))
        button.querySelector('small').textContent=count+'件・'+km(meters)
      }
    }
    function render(refit=true){
      if(bySport)legend()
      const active=tracks.filter(t=>included(t)&&t.checked)
      const rides=active.filter(t=>!t.isPlan)
      const total=rides.reduce((n,t)=>n+t.meters,0)
      source.clear(true)
      source.addFeatures(active.map(t=>t.feature))
      mapHost.dataset.segments=active.reduce((n,t)=>n+t.parts,0)
      mapHost.dataset.rides=rides.length
      summary.textContent=compare?compare.name+' ・ '+km(compare.distance_m):rides.length+'件・'+km(total)
      status.textContent=!tracks.length&&!skipped?'走行記録を保存すると、ここに道が残ります。':
        skipped?skipped+'件の経路を読み込めませんでした。':bySport&&!enabled.size?'表示する種目を選んでください。':!active.length?'表示する記録を選んでください。':''
      if(refit)fit()
    }
    function choices(){
      const filtered=tracks.filter(included)
      let offset=0
      const more=document.createElement('button')
      more.textContent='さらに表示'
      rows.replaceChildren(more)
      function append(){
        const fragment=document.createDocumentFragment()
        for(const t of filtered.slice(offset,offset+100)){
          const label=document.createElement('label'),box=document.createElement('input')
          box.type='checkbox'
          box.checked=t.checked
          box.onchange=()=>{t.checked=box.checked;render()}
          const info=document.createElement('span'),detail=document.createElement('small')
          detail.textContent=labels[t.sport]+' ・ '+t.day+' ・ '+km(t.meters)
          info.append(t.name,detail)
          label.append(box,info)
          fragment.append(label)
        }
        offset+=100
        more.before(fragment)
        more.hidden=offset>=filtered.length
      }
      more.onclick=append
      append()
    }
    function ready(){
      // Keep a stable z-index per ride. Sharing one stroke would batch
      // overlapping paths, losing the darker highlighter effect.
      tracks.forEach((t,i)=>{
        const style=compare?(t.isPlan?stroke('#075beb',9,0):stroke('#ff7000',5,1)):stroke(lineColor(t),8,i)
        t.feature.setStyle(style)
      })
      if(compare){
        for(const [i,id] of ['Plan','Ride'].entries()){
          const t=tracks[i],btn=$(id)
          btn.textContent=(i?'実走':'計画')+'　'+t.name
          btn.onclick=()=>{
            t.checked=!t.checked
            btn.setAttribute('aria-pressed',t.checked)
            render(false)
          }
        }
        render()
      }else{
        $('BySport').disabled=false
        year.length=1
        for(const y of [...new Set(tracks.map(t=>t.year))].sort((a,b)=>b.localeCompare(a)))
          year.add(new Option(y==='?'?'走行日不明':y+'年',y))
        render()
      }
    }
    if(!compare){
      function filterChanged(){
        if($('Panel').hidden)rows.replaceChildren()
        else choices()
        render()
      }
      for(const [sport,label] of Object.entries(labels)){
        const button=document.createElement('button')
        button.dataset.sport=sport
        button.style.setProperty('--sport',colors[sport])
        button.append(label,document.createElement('small'))
        button.onclick=()=>{
          if(enabled.has(sport))enabled.delete(sport)
          else enabled.add(sport)
          filterChanged()
        }
        sportButtons.set(sport,button)
        $('Sports').append(button)
      }
      $('BySport').onclick=()=>{
        bySport=!bySport
        $('BySport').setAttribute('aria-pressed',bySport)
        $('Sports').hidden=!bySport
        $('Pens').hidden=bySport
        dialog.classList.toggle('atlasBySport',bySport)
        $('Hint').textContent=bySport?'種目をタップして表示・非表示を切り替え':'何度も走った道ほど濃くなります'
        recolor()
        filterChanged()
      }
      for(const [label,color] of pens){
        const pen=document.createElement('button')
        pen.style.setProperty('--ink',color)
        pen.setAttribute('aria-label',label)
        pen.setAttribute('aria-pressed',color===ink)
        pen.onclick=()=>{
          $('Pens').querySelector('[aria-pressed="true"]').setAttribute('aria-pressed',false)
          pen.setAttribute('aria-pressed',true)
          ink=color
          try{localStorage.setItem('toge.highlighter',ink)}catch{}
          recolor()
        }
        $('Pens').append(pen)
      }
      $('Filters').onclick=()=>{
        const panel=$('Panel'),button=$('Filters')
        panel.hidden=!panel.hidden
        if(!panel.hidden&&!rows.childElementCount)choices()
        button.textContent=panel.hidden?'記録を選ぶ':'選択完了'
        button.setAttribute('aria-expanded',!panel.hidden)
        fit()
      }
      year.onchange=()=>{choices();render()}
      for(const id of ['All','None'])$(id).onclick=()=>{
        for(const t of tracks.filter(included))t.checked=id==='All'
        choices()
        render()
      }
    }
    async function load(){
      controller=new AbortController()
      const {signal}=controller
      const current=()=>!signal.aborted&&uid===getOwner()
      $('Retry').hidden=true
      dialog.querySelector('.atlasFoot').inert=true
      status.textContent='読み込み中…'
      tracks=[]
      skipped=0
      try{
        if(compare){
          const {data,error}=await client.from('ride_routes').select('id,user_id,name,xml')
            .eq('user_id',uid).eq('id',compare.route_id).abortSignal(signal).single()
          if(!current())return
          if(error||data?.user_id!==uid||data.id!==compare.route_id)throw Error()
          const xml=await activityTracks.original(client,compare,signal)
          if(!current())return
          tracks=[track(data,true),track({...compare,preview:null,xml})]
        }else{
          const seen=new Set()
          let start=0,legacy=false,lastYield=performance.now()
          while(current()){
            const size=legacy?10:50
            const page=await activityTracks.page(client,uid,start,size,signal,legacy)
            if(!current())return
            const {data}=page
            legacy=page.legacy
            const before=seen.size
            for(const row of data){
              if(seen.has(row.id))continue
              seen.add(row.id)
              if(!activityTracks.valid(row.preview)){
                row.preview=null
                row.xml=await activityTracks.original(client,row,signal)
                if(!current())return
              }
              try{tracks.push(track(row))}catch{skipped++}
              if(performance.now()-lastYield>12){
                status.textContent=seen.size+'件 読み込み中…'
                await new Promise(done=>setTimeout(done,0))
                if(!current())return
                lastYield=performance.now()
              }
            }
            start+=data.length
            status.textContent=seen.size+'件 読み込み中…'
            if(data.length<page.count)break
            if(seen.size===before)throw Error()
          }
        }
        ready()
        dialog.querySelector('.atlasFoot').inert=false
      }catch{
        if(!current())return
        tracks=[]
        status.textContent=compare?'比較できません。計画と通信状態をご確認ください。':'記録を取得できません。通信状態をご確認ください。'
        $('Retry').hidden=false
      }
    }
    $('Retry').onclick=load
    load()
  }
}
