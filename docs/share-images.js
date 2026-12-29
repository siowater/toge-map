'use strict'
;(() => {
  const $=id=>document.getElementById(id)
  const picker=$('shareThumbs'),more=$('chooseShares'),hint=$('sharePickHint')
  const strip=$('sharedImages'),preview=$('sharedPreview'),large=preview.querySelector('img')
  const warning=preview.querySelector('p')
  const limit=5, batch=12
  let reader,selection,fullUrl
  function clearPicker(){
    if(selection)selection.urls.forEach(url=>URL.revokeObjectURL(url))
    selection=null
    picker.replaceChildren()
    more.hidden=more.disabled=false
    more.textContent='写真を選ぶ'
    more.onclick=null
    hint.textContent=''
  }
  function start(client,uid,valid){
    clearPicker()
    const s=selection={urls:[],checked:new Set(),offset:0}
    const current=()=>selection===s&&valid()
    function update(){
      for(const box of picker.querySelectorAll('input')){
        box.disabled=!box.checked&&s.checked.size>=limit
      }
      hint.textContent=s.checked.size+' / '+limit+'枚を選択中'
    }
    async function add(row,number){
      const label=document.createElement('label'),img=document.createElement('img')
      label.textContent='読込中'
      picker.append(label)
      try{
        const key=uid+'/'+row.id+'/v1/thumb.jpg'
        const {data,error}=await client.storage.from('toge-photos-v2').download(key,{cacheNonce:crypto.randomUUID()},{cache:'no-store'})
        if(!current())return
        if(error||!data)throw Error()
        img.src=URL.createObjectURL(data)
        s.urls.push(img.src)
        img.alt='写真 '+number
        await img.decode()
        if(!current())return
        const box=document.createElement('input')
        box.type='checkbox'
        box.value=row.id
        box.onchange=()=>{
          if(!current())return
          if(box.checked&&s.checked.size<limit)s.checked.add(row.id)
          else{box.checked=false;s.checked.delete(row.id)}
          update()
        }
        label.replaceChildren(img,box)
        update()
      }catch{if(current())label.textContent='取得失敗'}
    }
    more.onclick=async()=>{
      if(!current())return
      more.disabled=true
      try{
        const {data,error}=await client.from('personal_photos').select('id').eq('owner_id',uid)
          .eq('status','ready').order('created_at',{ascending:false}).order('id').range(s.offset,s.offset+batch-1)
        if(!current())return
        if(error||!data)throw Error()
        if(!data.length&&!s.offset)hint.textContent='「自分のアルバム」→「自分の写真」から先に保存してください。'
        await Promise.all(data.map((row,i)=>add(row,s.offset+i+1)))
        if(!current())return
        s.offset+=data.length
        more.hidden=data.length<batch
        more.textContent='さらに表示'
      }catch{
        if(current())hint.textContent='一覧を取得できません。もう一度お試しください。'
      }finally{if(current())more.disabled=false}
    }
    return ()=>Array.from(s.checked)
  }

  function clearLarge(){
    large.removeAttribute('src')
    large.hidden=true
    if(fullUrl)URL.revokeObjectURL(fullUrl)
    fullUrl=null
    warning.textContent=''
  }
  preview.onclose=()=>{if(!preview.open)clearLarge()}
  function reset(){
    if(reader){
      reader.abort.abort()
      reader.urls.forEach(url=>URL.revokeObjectURL(url))
      reader=null
    }
    preview.close()
    clearLarge()
    strip.hidden=true
    strip.replaceChildren()
  }
  function show(cfg,token,count){
    reset()
    if(!Number.isInteger(count)||count<1||count>limit)return
    const s=reader={urls:[],abort:new AbortController(),index:0}
    async function get(slot,size){
      const res=await fetch(cfg.url+'/functions/v1/route-photo?slot='+slot+'&size='+size,{
        headers:{apikey:cfg.publishableKey,'x-toge-share':token},credentials:'omit',
        referrerPolicy:'no-referrer',cache:'no-store',redirect:'error',signal:s.abort.signal
      })
      if(!res.ok||res.headers.get('content-type')?.split(';')[0]!=='image/jpeg')throw Error()
      return res.blob()
    }
    async function open(slot){
      const index=++s.index
      const current=()=>s===reader&&preview.open&&index===s.index
      clearLarge()
      warning.textContent='写真を読み込み中…'
      preview.showModal()
      try{
        const blob=await get(slot,'image')
        if(!current())return
        large.src=fullUrl=URL.createObjectURL(blob)
        large.alt='共有写真 '+(slot+1)
        await large.decode()
        if(!current())return
        large.hidden=false
        warning.textContent=''
      }catch{if(current())warning.textContent='写真を開けません。通信やリンクの有効性をご確認ください。'}
    }
    strip.hidden=false
    const title=document.createElement('strong')
    title.textContent='写真 '+count+'枚'
    strip.append(title)
    for(let i=0;i<count;i++){
      const button=document.createElement('button')
      button.textContent=String(i+1)
      button.setAttribute('aria-label','写真 '+(i+1)+'を開く')
      button.onclick=()=>open(i)
      strip.append(button)
      get(i,'thumb').then(async blob=>{
        if(s!==reader)return
        const img=new Image()
        img.alt=''
        img.src=URL.createObjectURL(blob)
        s.urls.push(img.src)
        await img.decode()
        if(s===reader)button.replaceChildren(img)
      }).catch(()=>{if(s===reader)button.textContent='開く'})
    }
  }
  window.shareImages={start,clearPicker,show,reset}
})()
