window.createRideMap = function (onPick, notify, onLocation = ()=>{}) {
  const host = document.getElementById('map')
  const css = document.createElement('style')
  css.textContent = `
    #map {position:relative;overflow:hidden;background:#e4ecee}
    .ride-tools {position:absolute;z-index:3;display:flex;gap:5px;left:9px;top:9px}
    .ride-tools button,.ride-angle {border:1px solid #aebbc6;background:white;color:#16364e;
      border-radius:6px;box-shadow:0 1px 4px #18426a30;font:bold 13px/1.2 system-ui;
      height:40px;padding:0 10px;min-width:40px;cursor:pointer;touch-action:manipulation}
    .ride-tools button[aria-pressed="true"] {background:#1261db;color:white;border-color:#1157c1}
    .ride-tools button:active {filter:brightness(.92)}
    .ride-tools svg {vertical-align:middle;margin-right:4px}
    .ride-angle {position:absolute;top:54px;left:9px;z-index:3;display:flex;
      gap:8px;align-items:center;touch-action:none}
    .ride-angle[hidden] {display:none}
    .ride-angle input {width:125px;margin:0;accent-color:#1261db}
    .ride-angle output {width:42px;text-align:right}
    .ride-zoom {left:auto;right:9px;flex-direction:column;gap:3px}
    .ride-zoom button {padding:0;font-size:21px}
    .ride-locate {top:auto;bottom:9px}
    #map .ol-attribution {font:11px system-ui;background:#ffffffe0;color:#193b52}
    #map .ol-attribution a {color:inherit}
    #map .ol-attribution ul {padding:2px 5px}
  `
  document.head.append(css)
  const project = p => ol.proj.fromLonLat([p.lon,p.lat])
  const view = new ol.View({center:project({lon:139.7,lat:35.6}),zoom:10,maxZoom:19,minZoom:2,constrainRotation:false})
  const tiles = new ol.source.XYZ({
    url:'https://cyberjapandata.gsi.go.jp/xyz/std/{z}/{x}/{y}.png',
    maxZoom:18, attributions:'出典 <a href="https://maps.gsi.go.jp/development/ichiran.html" target="_blank" rel="noopener">地理院タイル</a>'
  })
  const layer = () => new ol.layer.Vector({source:new ol.source.Vector(),updateWhileInteracting:true})
  const route=layer(), selection=layer(), footage=layer(), pins=layer(), location=layer()
  const rotate = new ol.interaction.PinchRotate({threshold:0.06})
  rotate.setActive(false)
  const map = new ol.Map({
    target:host,view,
    layers:[new ol.layer.Tile({source:tiles}),route,footage,selection,pins,location],
    controls:[new ol.control.Attribution({collapsible:false})],
    interactions:ol.interaction.defaults.defaults({dragRotate:false,pinchRotate:false,doubleClickZoom:false}).extend([rotate])
  })
  const tools=document.createElement('div')
  tools.innerHTML=`
    <div class="ride-tools">
      <button type="button" data-action="fit">全体</button>
      <button type="button" data-action="north" title="北が上 → 自由回転 → 進行方向が上">
        <svg width="15" height="20" viewBox="0 0 15 20"><path d="M7.5 0L14 11L7.5 9L1 11Z" fill="#f04439"/><path d="M7.5 20L14 11L7.5 13L1 11Z" fill="#96acbe"/></svg><span>北が上</span>
      </button>
    </div>
    <label class="ride-angle" hidden><input aria-label="地図の回転角" type="range" min="-180" max="180" value="0"><output>0°</output></label>
    <div class="ride-tools ride-zoom">
      <button type="button" data-action="plus" aria-label="拡大">＋</button>
      <button type="button" data-action="minus" aria-label="縮小">−</button>
    </div>
    <div class="ride-tools ride-locate">
      <button type="button" data-action="here"><svg width="17" height="17" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="2"><circle cx="9" cy="9" r="6"/><circle cx="9" cy="9" r="1"/><path d="M9 0v3M0 9h3M9 15v3M15 9h3"/></svg>現在地</button>
      <button type="button" data-action="follow" aria-pressed="false">追従</button>
    </div>`
  host.append(tools)
  const btn = key => tools.querySelector('[data-action="'+key+'"]')
  const north=btn('north'),angle=tools.querySelector('label'),slider=angle.querySelector('input')
  let mode=0,heading=null,previous=null
  north.onclick=()=>{
    mode=(mode+1)%3
    const free=mode===1
    rotate.setActive(free)
    north.setAttribute('aria-pressed',String(mode!==0))
    north.querySelector('span').textContent=['北が上','自由回転','進行方向が上'][mode]
    angle.hidden=!free
    if(mode===0)view.setRotation(0)
    if(mode===2){
      view.setRotation(heading??0)
      if(!following)notify('追従をオンにすると、移動中の進行方向が上になります')
    }
  }
  function updateHeading(coords,p){
    const pos=project(p)
    const moving=coords.speed==null||coords.speed>=1
    if(moving&&Number.isFinite(coords.heading)){
      heading=-coords.heading*Math.PI/180
    }else if(moving&&previous){
      const dx=pos[0]-previous[0],dy=pos[1]-previous[1]
      const meters=Math.hypot(dx,dy)*Math.cos(p.lat*Math.PI/180)
      if(meters<Math.max(10,coords.accuracy||0))return
      heading=-Math.atan2(dx,dy)
    }
    previous=pos
    if(mode===2&&heading!==null)view.setRotation(heading)
  }
  slider.oninput=()=>view.setRotation(Number(slider.value)*Math.PI/180)
  view.on('change:rotation',()=>{
    const deg=Math.round(view.getRotation()*180/Math.PI)
    north.querySelector('svg').style.transform='rotate('+deg+'deg)'
    slider.value=deg
    angle.querySelector('output').value=deg+'°'
  })
  btn('plus').onclick=()=>view.setZoom(view.getZoom()+1)
  btn('minus').onclick=()=>view.setZoom(view.getZoom()-1)

  const {Style,Circle,Fill,Stroke,Text}=ol.style
  function draw(target,geometry,style){
    const feature=new ol.Feature(geometry)
    feature.setStyle(style)
    target.getSource().addFeature(feature)
  }
  const lineStyle=(color,width,zIndex)=>new Style({stroke:new Stroke({color,width}),zIndex})
  let colored=false
  function paintRoute(){
    route.getSource().clear()
    const groups=new Map()
    let lastColor
    for(let i=1;i<points.length;i++){
      const p=points[i-1]
      if(p.seg!==points[i].seg){lastColor=null;continue}
      const color=colored?window.gradeColor(p.grade):'#1261db'
      if(!groups.has(color))groups.set(color,[])
      const lines=groups.get(color)
      if(lastColor!==color)lines.push([xy[i-1]])
      lines.at(-1).push(xy[i])
      lastColor=color
    }
    for(const [color,lines] of groups)draw(route,new ol.geom.MultiLineString(lines),[
      lineStyle('#ffffffde',8,-2),lineStyle(color,4.5,-1)
    ])
    pin(route,points[0],'#008553','S')
    pin(route,points.at(-1),'#293c57','G')
  }
  function setColors(enabled){
    colored=enabled
    if(points.length)paintRoute()
  }
  const selectedStyle=[lineStyle('#fff',12,-3),lineStyle('#693707',9,-2),lineStyle('#ff9e16',6,-1)]
  let visible=[],detail=-1
  function highlight(lo,hi){
    // Cache subpixel simplification, retaining both endpoints of each track segment.
    const level=Math.floor(view.getZoom())
    if(level!==detail){
      detail=level
      visible=[]
      const step=view.getResolutionForZoom(level+1)*0.6
      for(let i=0;i<xy.length;i++){
        const prev=visible.at(-1)
        if(i>0&&i<xy.length-1&&points[i-1].seg===points[i].seg&&points[i+1].seg===points[i].seg&&
          Math.abs(xy[i][0]-xy[prev][0])<step&&Math.abs(xy[i][1]-xy[prev][1])<step)continue
        visible.push(i)
      }
    }
    let l=0,r=visible.length
    while(l<r){
      const mid=(l+r)>>1
      if(points[visible[mid]].d<=lo.d)l=mid+1
      else r=mid
    }
    let seg=lo.seg
    const lines=[[project(lo)]]
    for(;l<visible.length;l++){
      const i=visible[l],p=points[i]
      if(p.d>=hi.d)break
      if(p.seg!==seg){lines.push([]);seg=p.seg}
      lines.at(-1).push(xy[i])
    }
    if(seg===hi.seg)lines.at(-1).push(project(hi))
    draw(selection,new ol.geom.MultiLineString(lines.filter(line=>line.length>1)),selectedStyle)
  }
  function pin(target,p,color,label='',z=1){
    if(!p)return
    draw(target,new ol.geom.Point(project(p)),new Style({
      zIndex:z,image:new Circle({radius:label?11:7,fill:new Fill({color}),stroke:new Stroke({color:'#fff',width:2.5})}),
      text:new Text({text:label,font:'bold 13px sans-serif',fill:new Fill({color:'#fff'})})
    }))
  }
  let points=[],xy=[],lastA,lastB,clipStart,clipEnd
  function fit(){
    clearSpotFocus()
    stop()
    if(points.length)view.fit(ol.extent.boundingExtent(xy),{padding:[48,46,48,46],maxZoom:16})
  }
  btn('fit').onclick=fit
  function clip(lo,hi){
    clipStart=lo?.d
    clipEnd=hi?.d
    footage.getSource().clear()
    if(!lo)return
    const path=[project(lo)]
    for(let i=0;i<points.length;i++){
      if(points[i].d>lo.d && points[i].d<hi.d)path.push(xy[i])
    }
    path.push(project(hi))
    draw(footage,new ol.geom.LineString(path),[lineStyle('#fff',12,-2),lineStyle('#8735bf',8,-1)])
    pin(footage,hi,'#8735bf','■')
    pin(footage,lo,'#8735bf','▶',2)
  }
  function focusClip(){
    clearSpotFocus()
    if(footage.getSource().isEmpty())return
    stop()
    map.updateSize()
    view.fit(footage.getSource().getExtent(),{padding:[58,56,54,56],maxZoom:19})
  }
  function setRoute(list){
    points=list
    xy=points.map(project)
    for(const l of [route,pins,selection])l.getSource().clear()
    lastA=lastB=null
    detail=-1
    paintRoute()
    fit()
  }
  function show(cursor,a,b){
    if(a?.d!==lastA?.d||b?.d!==lastB?.d){
      selection.getSource().clear()
      if(a&&b){
        const [lo,hi]=a.d<=b.d?[a,b]:[b,a]
        highlight(lo,hi)
      }
      pin(selection,a,'#bf5300','A')
      pin(selection,b,'#bf5300','B')
      lastA=a
      lastB=b
    }
    pins.getSource().clear()
    if(cursor&&(syncing || (cursor.d!==clipStart&&cursor.d!==clipEnd))&&cursor.d!==a?.d&&cursor.d!==b?.d)pin(pins,cursor,'#ef3027')
  }
  view.on('change:resolution',()=>{
    if(lastA&&lastB&&Math.floor(view.getZoom())!==detail){
      selection.getSource().clear()
      const [a,b]=lastA.d<=lastB.d?[lastA,lastB]:[lastB,lastA]
      highlight(a,b)
      pin(selection,lastA,'#bf5300','A')
      pin(selection,lastB,'#bf5300','B')
    }
  })
  function nearest([x,y],limit){
    let best=limit**2,distance=null
    for(let i=1;i<xy.length;i++){
      const p=points[i-1],q=points[i]
      if(p.seg!==q.seg)continue
      const [u,v]=xy[i-1],dx=xy[i][0]-u,dy=xy[i][1]-v
      const t=Math.max(0,Math.min(1,((x-u)*dx+(y-v)*dy)/(dx*dx+dy*dy||1)))
      const err=(x-u-t*dx)**2+(y-v-t*dy)**2
      if(err<=best){best=err; distance=p.d+t*(q.d-p.d)}
    }
    return distance
  }
  function inspect(cursor){
    clearSpotFocus()
    if(!syncing)stop()
    if(!cursor)return
    const coord=project(cursor),pixel=map.getPixelFromCoordinate(coord)
    if(!pixel)return
    const [w,h]=map.getSize()
    if(pixel[0]<14||pixel[0]>w-14||pixel[1]<14||pixel[1]>h-14)view.setCenter(coord)
  }
  let syncing=false
  function setSync(value){
    syncing=value
    spotLayer.hidden=value
    if(value)stop()
    map.updateSize()
  }
  const spotLayer=document.createElement('div')
  spotLayer.style.cssText='position:absolute;inset:0;pointer-events:none;z-index:2'
  host.append(spotLayer)
  let spots=[],selectSpot,countSpots,spotPicker=null,lastTransform='',lastCounts=''
  let focusedSpot=null
  function clearSpotFocus(){
    if(!focusedSpot)return
    focusedSpot.button?.remove()
    focusedSpot=null
    lastTransform=''
    map.render()
  }
  function focusSpot(item){
    stop()
    view.cancelAnimations()
    map.updateSize()
    clearSpotFocus()
    // A facility can also come from the 'next stop' row while its category is hidden.
    focusedSpot=spots.find(spot=>spot.item===item)||{item,coord:project(item)}
    lastTransform=''
    if(view.getZoom()<16)view.setZoom(16)
    view.setCenter(focusedSpot.coord)
    map.render()
  }
  function setSpots(items,onSelect,onCount){
    const keep=focusedSpot?.item
    focusedSpot=null
    spotLayer.replaceChildren()
    spots=items.map(item=>({item,coord:project(item)}))
      .sort((a,b)=>Number(b.item.manual)-Number(a.item.manual))
    if(keep)focusedSpot=spots.find(spot=>spot.item===keep)||null
    selectSpot=onSelect
    countSpots=onCount
    lastTransform=lastCounts=''
    map.render()
  }
  map.on('postrender',event=>{
    const frame=event.frameState
    if(!frame||(!countSpots&&!spots.length))return
    const [w,h]=frame.size
    const transform=[w,h,...frame.coordinateToPixelTransform].join(',')
    if(transform===lastTransform)return
    lastTransform=transform
    const limit=Math.max(4,Math.min(36,Math.floor(w*h/8500)))
    const inside=[]

    const candidates=focusedSpot?[focusedSpot,...spots.filter(s=>s!==focusedSpot)]:spots
    for(const spot of candidates){
      const [x,y]=map.getPixelFromCoordinate(spot.coord)
      if(x>=0&&x<w&&y>=0&&y<h){

        inside.push({spot,x,y})
      }else spot.button?.remove()
    }
    const occupied=[]
    for(const {spot,x,y} of inside){
      if(occupied.length>=limit||(spot!==focusedSpot&&!spot.item.manual&&inside.length>limit)||
         occupied.some(p=>Math.abs(x-p.x)<32&&Math.abs(y-p.y)<32)){
        spot.button?.remove()
        continue
      }
      occupied.push({x,y})
      if(!spot.button){
        const button=window.spotButton(spot.item)
        button.type='button'
        button.style.position='absolute'
        button.style.pointerEvents='auto'
        button.onclick=()=>selectSpot(spot.item)
        spot.button=button
      }
      const button=spot.button
      button.style.left=(x-14)+'px'
      button.style.top=(y-(y>40?36:14))+'px'
      button.classList.toggle('raised',y>40)
      button.classList.toggle('focusedSpot',spot===focusedSpot)
      if(!button.parentNode)spotLayer.append(button)
    }
    const counts=[occupied.length,inside.length,limit]
    if(counts.join(',')!==lastCounts){
      lastCounts=counts.join(',')
      countSpots?.(...counts)
    }
  })
  function pickSpot(callback){
    if(callback)stop()
    spotPicker=callback
    spotLayer.inert=!!callback
    map.getViewport().style.cursor=callback?'crosshair':''
  }
  map.on('singleclick',event=>{
    if(spotPicker){
      const callback=spotPicker
      pickSpot(null)
      const [lon,lat]=ol.proj.toLonLat(event.coordinate)
      callback({lat,lon})
      return
    }
    const distance=nearest(event.coordinate,view.getResolution()*22)
    if(distance!=null){stop();onPick(distance)}
  })

  let revision=0,following=false,timer
  const follow=btn('follow')
  function stop(){
    revision++
    clearTimeout(timer)
    following=false
    follow.textContent='追従'
    follow.setAttribute('aria-pressed','false')
    btn('here').lastChild.textContent='現在地'
  }
  function locate(repeat){
    clearSpotFocus()
    stop()
    if(!navigator.geolocation||!window.isSecureContext)return notify('現在地にはHTTPSまたはlocalhostでの接続が必要です')
    following=repeat
    if(repeat){
      follow.textContent='追従中'
      follow.setAttribute('aria-pressed','true')
    }else btn('here').lastChild.textContent='測位中'
    const token=revision
    function request(){
      const start=Date.now()
      navigator.geolocation.getCurrentPosition(({coords})=>{
        if(token!==revision)return
        const p={lon:coords.longitude,lat:coords.latitude}
        updateHeading(coords,p)
        location.getSource().clear()
        pin(location,p,'#008bdd')
        view.setCenter(project(p))
        onLocation(nearest(project(p),100/Math.cos(p.lat*Math.PI/180)))
        if(view.getZoom()<14)view.setZoom(14)
        if(following)timer=setTimeout(request,Math.max(0,5000-(Date.now()-start)))
        else stop()
      },error=>{
        if(token!==revision)return
        stop()
        onLocation(undefined)
        notify(error.code===1?'位置情報の利用をブラウザで許可してください':'現在地を取得できません。屋外でもう一度お試しください')
      },{enableHighAccuracy:true,maximumAge:0,timeout:12000})
    }
    request()
  }
  btn('here').onclick=()=>locate(false)
  follow.onclick=()=>following?stop():locate(true)
  map.on('pointerdrag',()=>{if(following){stop();notify('地図の操作により追従を解除しました')}})
  return {setSync,clip,focusClip,setRoute,show,inspect,setColors,setSpots,pickSpot,focusSpot}
}
