'use strict'
// Keep the original controls (and their handlers) on both entry paths.
;(() => {
  const $=id=>document.getElementById(id)
  const routes=$('routes'),shelf=$('activityShelf')
  if(!routes||!shelf)return
  const rows=$('activityRows'),source=$('activitySource'),filter=$('activityFilter')
  const sports=$('bulkSports'),choose=$('bulkChoose'),single=$('activityImport')
  const originalLabel=choose.textContent
  let compact=false,options,save,buttons
  function fold(cls,label,items){
    const box=document.createElement('details'),summary=document.createElement('summary')
    box.className=cls
    summary.textContent=label
    items[0].before(box)
    box.append(summary,...items)
    return box
  }
  function unfolded(box){
    box.replaceWith(...Array.from(box.children).slice(1))
  }
  function organize(row){
    if(!row.matches('.cloudRow')||row.querySelector('.recordTools'))return
    const tools=Array.from(row.children).filter(el=>!el.matches('.routeCard'))
    if(tools.length)fold('recordTools','種目・計画・イベント・削除',tools)
  }
  function selected(){
    const names=Array.from(sports.querySelectorAll('input:checked'),el=>el.parentElement.textContent)
    options.firstElementChild.textContent='取り込む種目　'+(names.join('・')||'未選択')
  }
  function pressed(){
    for(const button of buttons.children)button.setAttribute('aria-pressed',button.value===filter.value)
  }
  function chips(){
    const strip=document.createElement('div')
    strip.className='recordFilters'
    strip.setAttribute('role','group')
    strip.setAttribute('aria-label','一覧の種目')
    const names={'':'すべて',running:'ラン',walking:'徒歩',hiking:'登山'}
    for(const option of filter.options){
      const b=document.createElement('button')
      b.type='button'
      b.value=option.value
      b.textContent=names[b.value]||option.textContent
      b.setAttribute('aria-label',option.textContent)
      b.onclick=()=>{
        if(filter.value===b.value)return
        filter.value=b.value
        filter.dispatchEvent(new Event('change',{bubbles:true}))
      }
      strip.append(b)
    }
    filter.parentElement.after(strip)
    return strip
  }
  const observer=new MutationObserver(changes=>{
    for(const change of changes){
      if(change.target===source)save.open=!$('activitySport').disabled
      if(change.target===rows)for(const row of change.addedNodes)organize(row)
    }
    pressed()
  })
  window.syncShelfView=()=>{
    const active=routes.dataset.screen==='records'
    if(active===compact)return
    compact=active
    if(active){
      options=fold('importOptions','',[sports])
      selected()
      sports.addEventListener('change',selected)
      choose.textContent='＋ GPX・FIT・ZIPを選ぶ'
      save=fold('singleImport','開いているGPXを保存',[single.previousElementSibling,single,single.nextElementSibling])
      save.open=!$('activitySport').disabled
      buttons=chips()
      pressed()
      filter.addEventListener('change',pressed)
      for(const row of rows.children)organize(row)
      observer.observe(rows,{childList:true})
      observer.observe(source,{childList:true})
    }else{
      observer.disconnect()
      sports.removeEventListener('change',selected)
      filter.removeEventListener('change',pressed)
      choose.textContent=originalLabel
      buttons.remove()
      unfolded(options)
      unfolded(save)
      rows.querySelectorAll('.recordTools').forEach(unfolded)
    }
  }
  window.syncShelfView()
})()
