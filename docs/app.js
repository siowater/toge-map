'use strict'
const el=id=>document.getElementById(id)
let points=[], cursor, a, b, timer
let maximum,request,rangeMode=true,colored=false
function notify(msg){
  clearTimeout(timer)
  el('toast').textContent=msg
  el('toast').hidden=false
  timer=setTimeout(()=>el('toast').hidden=true,4000)
}
const mapView=createRideMap(pick,notify,d=>{
  gpsD=d
  gpsTime=new Date().toTimeString().slice(0,5)
  showAhead()
  if(d===undefined)return
  cursor=d==null?null:at(d)
  render()
})
const profile=createProfile(d=>{
  cursor=at(d)
  mapView.inspect(cursor)
  render()
},pick,(x,y)=>{
  if(Math.abs(x-y)<.01)return
  a=at(Math.min(x,y))
  b=at(Math.max(x,y))
  cursor=x<y?b:a
  mapView.inspect(cursor)
  render()
})
function mode(enabled){
  rangeMode=enabled
  profile.setRangeMode(enabled)
  el('range').setAttribute('aria-pressed',enabled)
  el('trace').setAttribute('aria-pressed',!enabled)
  a=b=null
  render()
}
el('trace').onclick=()=>mode(false)
el('range').onclick=()=>mode(true)
profile.setRangeMode(true)
el('zoomout').onclick=()=>profile.resetZoom()
el('colors').onclick=()=>{
  colored=!colored
  el('colors').setAttribute('aria-pressed',colored)
  el('legend').hidden=!colored
  mapView.setColors(colored)
  profile.setColors(colored)
  resize()
}
Array.from(el('legend').children).forEach((n,i)=>n.style.borderColor=gradeColor([-1,0,3,5,8,12][i]))
const split=el('split')
function resize(h){
  const graph=el('profile')
  if(!h&&!graph.style.height)return
  const map=el('map')
  const limit=graph.offsetHeight+map.offsetHeight-(parseFloat(getComputedStyle(map).minHeight)||202)
  graph.style.height=Math.max(96,Math.min(limit,h||graph.offsetHeight))+'px'
}
let origin
split.onpointerdown=e=>{
  split.setPointerCapture(e.pointerId)
  origin=e.clientY+el('profile').offsetHeight
}
split.onpointermove=e=>{if(split.hasPointerCapture(e.pointerId))resize(origin-e.clientY)}
split.onkeydown=e=>{
  if(['ArrowUp','ArrowDown'].includes(e.key)){
    e.preventDefault()
    resize(el('profile').offsetHeight+(e.key==='ArrowUp'?20:-20))
  }
}
window.addEventListener('resize',()=>resize())
const credit=document.createElement('a')
credit.id='credit'
credit.href='https://www.openstreetmap.org/copyright'
credit.target='_blank'
credit.textContent='経路 © OpenStreetMap contributors'
el('map').append(credit)

function distance(p,q){
  const r=Math.PI/180
  const h=Math.sin((p.lat-q.lat)*r/2)**2+
    Math.cos(p.lat*r)*Math.cos(q.lat*r)*Math.sin((p.lon-q.lon)*r/2)**2
  return 12742000*Math.asin(Math.min(1,Math.sqrt(h)))
}
function loadRoute(list,name,demo=false,waypoints=[],spotCloud=null){
  let prev,d=0
  for(const p of list){
    if(prev && prev.seg===p.seg)d+=distance(prev,p)
    p.d=d
    prev=p
  }
  if(!(d>0))throw Error('距離のあるトラックまたはルートを含むGPXまたはKMLを選んでください')
  request?.abort()
  request=new AbortController()
  el("toast").hidden=true
  clips.clear()
  points=list
  maximum=analyze(points)
  el('source').textContent=''
  el('name').textContent=name
  credit.hidden=el('badge').hidden=!demo
  el('length').textContent=km(d)+' km'
  mapView.setRoute(points)
  profile.setRoute(points)
  cursor=at(demo?d*.37:0)
  gpsD=undefined
  spots.load(list,demo,waypoints,spotCloud)
  window.dispatchEvent(new CustomEvent('toge-route',{detail:spotCloud}))
  a=b=null
  render()
  if(list.some(p=>p.ele==null))supplement(list,request.signal)
}
async function supplement(list,signal){
  const count=()=>list.filter(p=>p.ele==null).length
  const missing=count()
  try{
    await fillElevations(list,signal,(i,n)=>el('source').textContent='標高取得 '+i+'/'+n)
  }catch{ /* 取得できない点は欠測のまま扱う */ }
  if(signal.aborted)return
  const left=count()
  el('source').textContent=left===missing?'標高欠測':left?'一部補完':'地理院補完'
  if(left)notify('標高が未取得の点が '+left+' 件あります')
  maximum=analyze(list)
  for(const p of [a,b,cursor])if(p)p.ele=at(p.d).ele
  mapView.setColors(colored)
  profile.setColors(colored)
  showAhead()
  render()
}
function at(d){
  let l=0,h=points.length-1
  while(h-l>1){
    const m=(l+h)>>1
    if(points[m].d<d)l=m
    else h=m
  }
  const p=points[l],q=points[h]
  if(d<=p.d)return p
  if(d>=q.d)return q
  const t=(d-p.d)/(q.d-p.d)
  const mix=k=>p[k]+t*(q[k]-p[k])
  return {d,lat:mix('lat'),lon:mix('lon'),ele:p.ele==null||q.ele==null?null:mix('ele'),seg:p.seg}
}
function pick(d){
  if(clips.seek(d))return
  cursor=at(d)
  if(!rangeMode){render();return}
  if(!a||b){a=cursor;b=null}
  else if(Math.abs(a.d-d)<0.01)return notify('別の地点を選んでください')
  else {b=cursor;if(a.d>b.d)[a,b]=[b,a]}
  render()
}
const km=d=>(d/1000).toFixed(2)
const signed=(v,n)=>(v>0?'+':'')+v.toFixed(n)
function render(){
  mapView.show(cursor,a,b)
  profile.show(cursor,a,b)
  clips.selection(a,b)
  el('reset').disabled=!a
  el('position').textContent=cursor?km(cursor.d)+' km ／ '+(cursor.ele==null?'—':Math.round(cursor.ele))+' m':'コースから離れています'
  const hint=clips.hint()
  if(hint){
    // Only the cursor changes during playback. Avoid recalculating the entire route's maximum grade.
    if(el('guide').textContent!==hint)el('guide').textContent=hint
    return
  }
  el('guide').textContent=b?'A '+km(a.d)+' km　→　B '+km(b.d)+' km':a?'A '+km(a.d)+' km　次にもう1点をタップ':rangeMode?'坂の入口から頂上までドラッグ、または2点をタップ':'グラフをなぞって地図上の位置を確認'
  const start=b?a:points[0],end=b||points.at(-1)
  const len=end.d-start.d,dh=end.ele-start.ele
  const valid=start.ele!=null&&end.ele!=null&&start.seg===end.seg
  el('distanceLabel').textContent=b?'区間距離':'全長'
  el('distance').textContent=len<10?(len/1000).toFixed(3):km(len)
  el('height').textContent=valid?signed(dh,1):'—'
  const peak=maximum(start.d,end.d)
  el('max').textContent=peak==null?'—':signed(peak,1)
  el('grade').textContent=valid?signed(100*dh/len,1):'—'
}
function parseRoute(xml,collect){
  const doc=new DOMParser().parseFromString(xml,'application/xml')
  if(doc.querySelector('parsererror'))throw Error('ファイルを解析できません')
  if(doc.documentElement.localName==='kml')return parseKML(doc)
  if(doc.documentElement.localName!=='gpx')throw Error('GPXまたはKMLを選んでください')
  if(collect)collect(readWaypoints(doc))
  const all=tag=>Array.from(doc.getElementsByTagNameNS('*',tag))
  const tracks=all('trkseg')
  const result=[]
  const num=s=>s?.trim()?Number(s):NaN
  ;(tracks.length?tracks:all('rte')).forEach((group,seg)=>{
    for(const node of group.children){
      if(node.localName!==(tracks.length?'trkpt':'rtept'))continue
      const lat=num(node.getAttribute('lat')),lon=num(node.getAttribute('lon'))
      if(!(Math.abs(lat)<=90&&Math.abs(lon)<=180))throw Error('緯度・経度が不正な地点があります')
      const z=num(Array.from(node.children).find(n=>n.localName==='ele')?.textContent)
      const stamp=Array.from(node.children).find(n=>n.localName==='time')?.textContent.trim()
      const ms=stamp && /(?:Z|[+-]\d{2}:?\d{2})$/i.test(stamp)?Date.parse(stamp):NaN
      result.push({lat,lon,seg,time:Number.isFinite(ms)?ms:null,ele:Math.abs(z)<100000?z:null})
    }
  })
  return result
}
el('reset').onclick=()=>{a=b=null;render()}
el('open').onclick=()=>el('file').click()
let currentFile=null
function openFile(file){
  let waypoints=[],gpx=false
  const list=parseRoute(file.xml,items=>{waypoints=items;gpx=true})
  loadRoute(list,file.name,false,waypoints,file.spotCloud)
  // Use the displayed track's segmented distance. Never infer intent from timestamps.
  file.activityInfo=gpx?{
    distance_m:list[list.length-1].d,
    started_at:list.find(p=>Number.isFinite(p.time))?.time??null
  }:null
  currentFile=file
}
el('file').onchange=async e=>{
  const f=e.target.files[0]
  if(!f)return
  e.target.value=''
  try{openFile({xml:await f.text(),name:f.name})}
  catch(error){notify(error.message)}
}
const dialog=document.querySelector('dialog')
el('help').onclick=()=>dialog.showModal()
function demo(){
  currentFile=null
  loadRoute(sample.map(([lon,lat,ele])=>({lon,lat,ele,seg:0})),'奥多摩駅 〜 柳沢峠',true)
}
let gpsD,gpsTime,facilities=[]
const remainingText=m=>m<1000?Math.round(m)+' m':km(m)+' km'
function showAhead(){
  const box=el('ahead'),row=el('remaining')
  box.hidden=gpsD===undefined
  row.replaceChildren()
  if(box.hidden)return
  el('gpsLabel').textContent=gpsTime+' 測位'
  el('gpsHint').textContent=gpsD===null?'コースから離れています':'次の施設まで（寄り道を除く）'
  if(gpsD===null)return
  const kinds=['drink','toilet','shop']
  const candidates=facilities.filter(p=>!p.offRoute&&kinds.includes(p.type))
  if(!candidates.length){
    el('gpsHint').textContent='「補給・地点」から施設を検索'
    return
  }
  nextStops(candidates,gpsD,at).forEach((info,i)=>{
    const button=document.createElement('button'),type=kinds[i]
    const label=document.createElement('span'),dist=document.createElement('strong')
    label.textContent=spotKinds[type]
    dist.textContent=info?remainingText(info.remaining):'—'
    button.append(spotSymbol(type),label,dist)
    button.disabled=!info
    if(info)button.onclick=()=>spots.select(info.item)
    row.append(button)
  })
}
const spots=createSpots(mapView,profile,item=>{
  cursor=at(item.d)
  mapView.inspect(item)
  const line=el('toSpot')
  line.textContent=''
  if(!item.offRoute&&Number.isFinite(gpsD)&&item.d>=gpsD){
    const from=at(gpsD),len=item.d-gpsD
    const parts=['測位地点から '+remainingText(len)]
    if(from.seg===cursor.seg&&from.ele!=null&&cursor.ele!=null){
      const dh=cursor.ele-from.ele
      parts.push('標高差 '+signed(dh,0)+' m')
      if(len>=10)parts.push('平均勾配 '+signed(100*dh/len,1)+'%')
    }
    line.textContent=parts.join(' ／ ')
  }
  render()
},items=>{facilities=items;showAhead()})
const clips=createClips(mapView,profile,()=>points,()=>{
  mode(true)
},d=>{
  a=b=null
  cursor=at(d)
  if(clips.hint())mapView.inspect(cursor)
  render()
})
const album=createPhotoAlbum(mapView,spots,p=>{
  cursor=at(p.d)
  mapView.inspect(p)
  render()
})
createGpxExport(()=>({points,items:facilities.filter(item=>!item.privatePlace),title:el('name').textContent,demo:!currentFile}))
el('demo').onclick=()=>{dialog.close();demo()}
demo()
createRoutes(()=>currentFile?.activityId?null:currentFile,openFile,notify)
