'use strict'
function gradeColor(g){
  return g==null?'#85929e':g<0?'#0879d9':g<3?'#459624':g<5?'#c29c00':g<8?'#f47700':g<12?'#da3530':'#9231ad'
}
// A linear profile's steepest fixed-length window has an endpoint at a vertex or selection boundary.
function analyze(list){
  const spans=[]
  let run
  for(const p of list){
    p.grade=null
    if(p.ele==null){run=null;continue}
    if(!run||run.seg!==p.seg){
      run={seg:p.seg,pts:[]}
      spans.push(run)
    }
    if(run.pts.at(-1)?.d!==p.d)run.pts.push(p)
  }
  for(const s of spans){
    const ps=s.pts
    s.lo=ps[0].d
    s.hi=ps.at(-1).d
    function elevation(d){
      let i=0,j=ps.length-1
      while(j-i>1){
        const mid=(i+j)>>1
        if(ps[mid].d<d)i=mid
        else j=mid
      }
      const p=ps[i],q=ps[j]
      return p.ele+(q.ele-p.ele)*(d-p.d)/(q.d-p.d)
    }
    const width=Math.min(100,s.hi-s.lo)
    if(width<=0)continue
    s.grade=d=>100*(elevation(d+width)-elevation(d))/width
    s.values=[]
    for(const [index,p] of ps.entries()){
      const next=ps[index+1]
      const mid=next?(p.d+next.d)/2:p.d
      if(next)p.grade=s.grade(Math.max(s.lo,Math.min(s.hi-width,mid-width/2)))
      if(p.d+100<=s.hi)s.values.push([p.d,s.grade(p.d)])
      if(p.d-100>=s.lo)s.values.push([p.d-100,s.grade(p.d-100)])
    }
  }
  return (start,end)=>{
    let result=-Infinity
    for(const s of spans){
      const l=Math.max(s.lo,start),r=Math.min(s.hi,end)-100
      if(l>r)continue
      result=Math.max(result,s.grade(l),s.grade(r))
      for(const [d,g] of s.values)if(d>=l&&d<=r&&g>result)result=g
    }
    return Number.isFinite(result)?result:null
  }
}
function parseKML(doc){
  const list=[]
  const number=v=>v?.trim()?Number(v):NaN
  const shapes=[...doc.getElementsByTagNameNS('*','*')].filter(n=>['LineString','Track'].includes(n.localName))
  shapes.forEach((shape,seg)=>{
    const children=[...shape.children]
    const mode=children.find(n=>n.localName==='altitudeMode')?.textContent.trim()
    const coords=shape.localName==='Track'?
      children.filter(n=>n.localName==='coord').map(n=>n.textContent.trim().split(/\s+/)):
      (children.find(n=>n.localName==='coordinates')?.textContent.trim()||'').split(/\s+/).filter(Boolean).map(s=>s.split(','))
    const useAltitude=mode==='absolute'||(!mode&&coords.some(c=>Math.abs(number(c[2]))>0))
    for(const c of coords){
      const [lon,lat,z]=c.map(number)
      if(!(Math.abs(lat)<=90&&Math.abs(lon)<=180))throw Error('KMLの緯度・経度を確認してください')
      list.push({lon,lat,seg,ele:useAltitude&&Math.abs(z)<100000?z:null})
    }
  })
  return list
}

