'use strict'
function createRideAtlas(getClient,getOwner,live=false){
  const {labels,colors}=window.rideSports
  const pens=[['ピンク','#ff006c'],['グリーン','#00ba59'],['ブルー','#1261db'],['オレンジ','#ff6400']]
  const date=new Intl.DateTimeFormat('ja-JP',{year:'numeric',month:'2-digit',day:'2-digit'})
  const localDay=d=>[d.getFullYear(),d.getMonth()+1,d.getDate()].map((n,i)=>String(n).padStart(i?2:4,'0')).join('-')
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
      dateKey:dated?localDay(time):'',year:dated?String(time.getFullYear()):'?',day:dated?date.format(time):'走行日不明',
      feature:new ol.Feature(new ol.geom.MultiLineString(parts).transform('EPSG:4326','EPSG:3857')),parts:parts.length}
  }
  const stroke=(color,width,zIndex)=>new ol.style.Style({zIndex,stroke:new ol.style.Stroke({color,width,lineJoin:'round',lineCap:'round'})})
  return function show(compare){
    const streaming=live&&!compare
    const uid=getOwner(),client=getClient()
    if(!uid||compare&&compare.user_id!==uid||document.getElementById('atlasDialog'))return
    const dialog=document.createElement('dialog')
    dialog.id='atlasDialog'
    dialog.setAttribute('aria-labelledby','atlasTitle')
    dialog.innerHTML=`
      <div class="atlasHead">
        <div><strong id="atlasTitle">${compare?'計画と実走を比較':'走った道'}</strong><span>自分のみ</span>
          <div id="atlasSummary" aria-live="polite"></div>
          ${streaming?'<small id="atlasLiveStatus" role="status"></small>':''}
        </div>
        ${compare?'':'<button id="atlasBySport" aria-pressed="false" aria-controls="atlasSports" disabled>種目別</button>'}
        <button id="atlasClose">閉じる</button>
      </div>
      ${compare?'':`<div id="atlasPeriod" inert>
        <div class="atlasPick">
          <select id="atlasYear" aria-label="走行年"><option value="">全期間</option></select>
          <button id="atlasThisYear" aria-pressed="false">今年</button>
          <button id="atlasRange" aria-expanded="false" aria-controls="atlasDates">期間指定</button>
        </div>
        <div id="atlasDates" hidden>
          <input id="atlasFrom" type="date" aria-label="開始日">
          <span>〜</span>
          <input id="atlasTo" type="date" aria-label="終了日">
          <button id="atlasClearDates">解除</button>
          <small id="atlasDateError" role="status"></small>
        </div>
      </div>`}
      <div class="atlasStage">
        <div id="atlasMap" tabindex="0" aria-label="走行記録の地図"></div>
        <div class="atlasZoom"><button id="atlasPlus" aria-label="拡大">＋</button><button id="atlasMinus" aria-label="縮小">−</button><button id="atlasFit">全体</button></div>
        <div class="atlasNotice"><span id="atlasStatus" role="status"></span><button id="atlasRetry" hidden>再試行</button></div>
      </div>
      <div id="atlasPanel" hidden>
        <div class="atlasPick">
          <strong>記録を選ぶ</strong>
          <button id="atlasAll">全選択</button><button id="atlasNone">全解除</button>
        </div>
        <div id="atlasRows"></div>
      </div>
      <div class="atlasFoot">
        ${compare?`<button id="atlasPlan" aria-pressed="true">計画</button><button id="atlasRide" aria-pressed="true">実走</button>`:
        `<div id="atlasSports" role="group" aria-label="表示する種目" hidden></div>
         <div id="atlasPens" role="group" aria-label="蛍光ペンの色"></div><button id="atlasFilters" aria-controls="atlasPanel" aria-expanded="false">記録を選ぶ</button>`}
      </div>
      <div id="atlasHint">${compare?'ボタンで表示を切り替えられます':'色を選ぶと表示中の道をまとめて塗り替えます'}</div>`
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
    let tracks=[],ink=pens[2][1],skipped=0,controller
    try{
      const last=localStorage.getItem('toge.highlighter')
      if(pens.some(([,color])=>color===last))ink=last
    }catch{}
    // Reuse a single opaque stroke for every ride of a given sport.
    // No per-ride draw order or alpha accumulation on repeated paths.
    const styles=new Map(Object.keys(labels).map(s=>[s,stroke(ink,4,0)]))
    function close(){
      controller?.abort()
      window.removeEventListener('toge-user-change',close)
      map.setTarget(undefined)
      map.dispose()
      tracks=[]
      if(streaming)delete dialog.appendTracks
      dialog.close()
      dialog.remove()
    }
    $('Close').onclick=close
    dialog.oncancel=e=>{e.preventDefault();close()}
    window.addEventListener('toge-user-change',close)
    let manualView=false
    if(streaming){
      const manual=()=>{manualView=true}
      map.on('pointerdrag',manual)
      for(const event of ['wheel','dblclick','keydown'])
        mapHost.addEventListener(event,manual,{capture:true,passive:true})
      $('Plus').addEventListener('click',manual)
      $('Minus').addEventListener('click',manual)
    }
    function fit(){
      map.updateSize()
      if(streaming&&(manualView||view.getInteracting()))return
      const padding=mapHost.clientHeight<=155?[10,62,18,12]:[38,62,38,28]
      if(!source.isEmpty())view.fit(source.getExtent(),{padding,maxZoom:17})
    }
    $('Fit').onclick=()=>{manualView=false;fit()}
    $('Plus').onclick=()=>view.setZoom(view.getZoom()+1)
    $('Minus').onclick=()=>view.setZoom(view.getZoom()-1)
    const sportButtons=new Map()
    const enabled=new Set(Object.keys(labels))
    let bySport=false
    let from='',to='',selectedYear=''
    const period=t=>(from||to)
      ? !!t.dateKey&&(!from||t.dateKey>=from)&&(!to||t.dateKey<=to)
      : !selectedYear||t.year===selectedYear
    const included=t=>period(t)&&(!bySport||enabled.has(t.sport))
    function recolor(){
      for(const [sport,style] of styles)style.getStroke().setColor(bySport?colors[sport]:ink)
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
    function render(refit=true,appendFrom=null){
      if(bySport)legend()
      let rides=0,total=0,segments=0
      const visible=[]
      for(let i=0;i<tracks.length;i++){
        const t=tracks[i]
        if(!included(t)||!t.checked)continue
        if(!t.isPlan){
          rides++
          total+=t.meters
        }
        segments+=t.parts
        if(appendFrom===null||i>=appendFrom)visible.push(t.feature)
      }
      if(appendFrom===null)source.clear(true)
      if(visible.length)source.addFeatures(visible)
      mapHost.dataset.segments=segments
      mapHost.dataset.rides=rides
      summary.textContent=compare?compare.name+' ・ '+km(compare.distance_m):rides+'件・'+km(total)
      status.textContent=!tracks.length&&!skipped?'走行記録を保存すると、ここに道が残ります。':
        skipped?skipped+'件の経路を読み込めませんでした。':
        bySport&&!enabled.size?'表示する種目を選んでください。':
        !segments&&!tracks.some(period)?'この期間の記録はありません。':
        !segments?'表示する記録を選んでください。':''
      if(refit&&(appendFrom===null||visible.length))fit()
    }
    function choices(visible=100){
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
      while(offset<visible&&!more.hidden)append()
    }
    const years=new Set()
    function updateYears(appendFrom=0){
      const count=years.size
      for(let i=appendFrom;i<tracks.length;i++)years.add(tracks[i].year)
      years.add(String(new Date().getFullYear()))
      if(appendFrom&&years.size===count)return
      year.length=1
      for(const y of [...years].sort((a,b)=>b.localeCompare(a)))
        year.add(new Option(y==='?'?'走行日不明':y+'年',y))
      if(from||to){
        const option=new Option('指定期間','range')
        option.disabled=true
        year.add(option)
      }
      year.value=from||to?'range':selectedYear
      $('ThisYear').setAttribute('aria-pressed',selectedYear===String(new Date().getFullYear()))
    }
    const incoming=[],ids=new Set()
    let loaded=false
    if(streaming)dialog.appendTracks=batch=>{
      if(!dialog.open||uid!==getOwner()||!Array.isArray(batch))return
      if(!loaded){
        for(const row of batch)incoming.push(row)
        return
      }
      const before=tracks.length
      for(const row of batch){
        if(!row?.id||ids.has(row.id)||row.user_id&&row.user_id!==uid)continue
        try{
          if(!activityTracks.valid(row.preview))throw Error()
          const t=track(row)
          t.feature.setStyle(styles.get(t.sport))
          tracks.push(t)
          ids.add(row.id)
        }catch{skipped++}
      }
      if(tracks.length>before){
        updateYears(before)
        if(!$('Panel').hidden){
          const top=rows.scrollTop
          choices(rows.querySelectorAll('label').length)
          rows.scrollTop=top
        }else rows.replaceChildren()
      }
      render(true,before)
    }
    function ready(){
      tracks.forEach(t=>{
        const style=compare?(t.isPlan?stroke('#075beb',9,0):stroke('#ff7000',5,1)):styles.get(t.sport)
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
        updateYears()
        if(streaming){
          loaded=true
          for(const t of tracks)ids.add(t.id)
        }
        render()
        if(incoming.length)dialog.appendTracks(incoming.splice(0))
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
      const penHint=$('Hint').textContent
      $('BySport').onclick=()=>{
        bySport=!bySport
        $('BySport').setAttribute('aria-pressed',bySport)
        $('Sports').hidden=!bySport
        $('Pens').hidden=bySport
        dialog.classList.toggle('atlasBySport',bySport)
        $('Hint').textContent=bySport?'種目をタップして表示・非表示を切り替え':penHint
        recolor()
        filterChanged()
      }
      if(streaming){
        const label=document.createElement('strong')
        label.textContent='蛍光ペン'
        $('Pens').append(label)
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
      function expandDates(show){
        $('Dates').hidden=!show
        $('Range').setAttribute('aria-expanded',show)
        $('Range').textContent=show?'折りたたむ':'期間指定'
        $('DateError').textContent=''
        $('From').value=from
        $('To').value=to
      }
      function chooseYear(value){
        selectedYear=value
        from=to=''
        expandDates(false)
        updateYears()
        filterChanged()
      }
      year.onchange=()=>chooseYear(year.value)
      $('ThisYear').onclick=()=>chooseYear(String(new Date().getFullYear()))
      $('ClearDates').onclick=()=>chooseYear('')
      $('Range').onclick=()=>{
        expandDates($('Dates').hidden)
        fit()
      }
      $('From').onchange=$('To').onchange=()=>{
        const start=$('From').value,end=$('To').value
        if(start&&end&&start>end){
          $('DateError').textContent='終了日は開始日以降にしてください。'
          return
        }
        $('DateError').textContent=''
        from=start
        to=end
        selectedYear=''
        updateYears()
        filterChanged()
      }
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
        if(!compare)$('Period').inert=false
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
