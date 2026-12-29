'use strict'
// Parse route geometry on device. No map requests, including when opening the library.
;(() => {
  const ns='http://www.w3.org/2000/svg'
  const dates=new Intl.DateTimeFormat('ja-JP',{year:'numeric',month:'2-digit',day:'2-digit'})
  function linework({xml,preview,distance_m}) {
    const points=preview?preview.flatMap((line,seg)=>line.map(([lon,lat])=>({seg,lon,lat}))):parseRoute(xml)
    if(points.length<2)throw Error('形状なし')
    let left=Infinity,right=-Infinity,top=-Infinity,bottom=Infinity,meters=0
    for(const [i,p] of points.entries()){
      if(!preview && i && points[i-1].seg===p.seg)meters+=distance(points[i-1],p)
      left=Math.min(left,p.lon); right=Math.max(right,p.lon)
      bottom=Math.min(bottom,p.lat); top=Math.max(top,p.lat)
    }
    if(preview)meters=distance_m
    if(!Number.isFinite(meters)||meters<=0)throw Error('距離不明')
    const ratio=Math.cos((top+bottom)*Math.PI/360)
    const scale=Math.min(76/((right-left)*ratio),58/(top-bottom))
    const x=p=>+(48+(p.lon-(right+left)/2)*ratio*scale).toFixed(1)
    const y=p=>+(38-(p.lat-(top+bottom)/2)*scale).toFixed(1)
    let path='',lastX,lastY
    for(const [i,p] of points.entries()){
      const px=x(p),py=y(p)
      const start=!i||points[i-1].seg!==p.seg
      if(!start && points[i+1]?.seg===p.seg && Math.abs(lastX-px)<0.6 && Math.abs(lastY-py)<0.6)continue
      path+=(start?'M':'L')+px+' '+py
      lastX=px; lastY=py
    }
    return {path,meters,sx:x(points[0]),sy:y(points[0]),gx:lastX,gy:lastY}
  }
  function svg(parent,tag,attributes) {
    const elem=document.createElementNS(ns,tag)
    for(const [key,value] of Object.entries(attributes))elem.setAttribute(key,value)
    parent.append(elem)
    return elem
  }
  function render(thumb,metric,record){
    try{
      const {path,meters,sx,sy,gx,gy}=linework(record)
      const canvas=svg(thumb,'svg',{viewBox:'0 0 96 76','aria-hidden':'true'})
      svg(canvas,'path',{d:path,fill:'none',stroke:'#0b68b0','stroke-width':2.6,'stroke-linejoin':'round','stroke-linecap':'round'})
      const endsClose=Math.hypot(sx-gx,sy-gy)<7
      svg(canvas,'circle',{cx:sx,cy:sy,r:endsClose?6:4.6,fill:'#097959',stroke:'white','stroke-width':1.5})
      svg(canvas,'circle',{cx:gx,cy:gy,r:endsClose?3:4.6,fill:'#d34d22',stroke:'white','stroke-width':1.5})
      metric.textContent=meters<1000?Math.round(meters)+' m':(meters/1000).toFixed(2)+' km'
    }catch{
      thumb.textContent='形状不明'
      metric.textContent='距離不明'
    }
  }
  window.routeCard = record => {
    const button=document.createElement('button')
    button.type='button'
    button.className='routeCard'
    const thumb=document.createElement('span')
    thumb.className='routeThumb'
    const info=document.createElement('span')
    info.className='routeInfo'
    const name=document.createElement('strong')
    name.className='routeName'
    name.dir='auto'
    name.textContent=record.name
    const metric=document.createElement('span')
    metric.className='routeDistance'
    const date=document.createElement('span')
    date.className='routeDate'
    const stamp=Date.parse(record.createdAt)
    date.textContent=Number.isFinite(stamp)?'登録 '+dates.format(stamp):'登録日不明'
    info.append(name,metric,date)
    button.append(thumb,info)
    render(thumb,metric,record)
    return button
  }
})()
