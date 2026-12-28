'use strict'
function createGpxExport(current){
  const $=id=>document.getElementById(id)
  const panel=$('exportPanel'),list=$('exportList'),comments=$('exportComments')
  let entries=[],route
  function update(){
    const n=entries.filter(x=>x.check.checked).length
    $('exportCount').textContent='地点 '+n+' / '+entries.length+' 件'
    $('exportSave').textContent=n?'全経路と'+n+'地点を保存':'経路のみ保存'
    comments.disabled=!n
    $('exportMessage').textContent=''
  }
  function switchAll(value){
    for(const x of entries)x.check.checked=value
    update()
  }
  $('exportAll').onclick=()=>switchAll(true)
  $('exportNone').onclick=()=>switchAll(false)
  $('exportOpen').onclick=()=>{
    route=current()
    comments.checked=false
    $('exportTitle').textContent=route.title+(route.demo?'（サンプル・標高は仮）':'')
    list.replaceChildren()
    entries=[...route.items].sort((a,b)=>a.d-b.d).map(item=>{
      const row=document.createElement('label'),check=document.createElement('input')
      check.type='checkbox'
      check.checked=!!(item.imported||item.manual)
      check.onchange=update
      const text=document.createElement('span'),meta=document.createElement('small')
      text.textContent=item.name
      const source=item.manual?'手動':item.imported?'GPX':'検索'
      meta.textContent=source+' ・ '+spotKinds[item.type]+' ・ '+(item.offRoute?'コース外':(item.d/1000).toFixed(2)+' km')
      text.append(meta)
      if(item.comment){
        const note=document.createElement('small')
        note.textContent=item.comment
        text.append(note)
      }
      row.append(check,spotSymbol(item.type),text)
      list.append(row)
      return {check,item}
    })
    update()
    panel.showModal()
    panel.scrollTop=list.scrollTop=0
  }
  panel.onclose=()=>{route=null;entries=[];list.replaceChildren()}
  $('exportSave').onclick=()=>{
    try{
      const selected=entries.filter(x=>x.check.checked).map(({item})=>({
        ...item,comment:comments.checked?item.comment:''
      }))
      const title=route.title.replace(/\.(gpx|kml)$/i,'')+(route.demo?'（サンプル・標高は仮）':'')
      const gpx=writeGpx(route.points,selected,title,route.demo||selected.some(p=>!p.imported&&!p.manual))
      const blob=new Blob([gpx],{type:'application/gpx+xml'})
      const a=document.createElement('a')
      a.href=URL.createObjectURL(blob)
      a.download=title.replace(/[\\/:*?"<>|]/g,'_').slice(0,100)+'-峠マップ.gpx'
      panel.append(a)
      a.click()
      a.remove()
      setTimeout(()=>URL.revokeObjectURL(a.href),60000)
      $('exportMessage').textContent='ダウンロード先をご確認ください。元ファイルは変更していません。'
    }catch{
      $('exportMessage').textContent='書き出せませんでした。ファイルの内容をご確認ください。'
    }
  }
}
