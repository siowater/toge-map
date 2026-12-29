'use strict'
window.rideSports=(()=>{
  const labels={cycling:'自転車',running:'ランニング',walking:'ウォーキング',hiking:'登山・ハイキング',unknown:'未分類'}
  const colors={cycling:'#0764cf',running:'#ed5800',walking:'#008352',hiking:'#8d502c',unknown:'#656977'}
  const types={
    cycling:['cycling','biking','bicycle','roadcycling','gravelcycling','mountainbiking','mountainbike','bike','roadbike','ride','virtualride','ebiking','ebike','ebikeride','mtb','mountainbikeride','gravelride','自転車','サイクリング','ロードバイク'],
    running:['run','running','trailrun','trailrunning','streetrunning','ランニング','トレイルラン','トレイルランニング'],
    walking:['walk','walking','fitnesswalking','ウォーキング','散歩'],
    hiking:['hike','hiking','mountaineering','trekking','登山','ハイキング','トレッキング']
  }
  const aliases=new Map(Object.entries(types).flatMap(([key,values])=>values.map(v=>[v,key])))
  // GPX <type> is free text. Do not infer a sport from filenames, speed or numeric codes.
  function detect(xml){
    const doc=new DOMParser().parseFromString(xml,'application/xml')
    const groups=Array.from(doc.documentElement.children).filter(n=>['trk','rte'].includes(n.localName))
    const sports=new Set(groups.map(group=>{
      const text=Array.from(group.children).find(n=>n.localName==='type')?.textContent||''
      return aliases.get(text.normalize('NFKC').toLowerCase().replace(/[\s_-]+/g,''))||'unknown'
    }))
    return sports.size===1?[...sports][0]:'unknown'
  }
  function options(select,selected){
    for(const [key,name] of Object.entries(labels))select.add(new Option(name,key))
    select.value=selected
  }
  return {labels,colors,detect,options}
})()
