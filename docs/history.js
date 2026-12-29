'use strict'
// Keep segment boundaries. Overview simplification is never used to compute totals.
window.ridePreview=(()=>{
  function encode(points){
    const lines=[]
    let prev,line
    for(const p of points){
      if(!prev||p.seg!==prev.seg){line=[];lines.push(line)}
      line.push([p.lon,p.lat])
      prev=p
    }
    const output=[]
    for(const part of lines){
      if(part.length<2)continue
      const projection=new ol.geom.LineString(part).transform('EPSG:4326','EPSG:3857')
      let simplified=projection.simplify(8)
      for(let tolerance=16;simplified.getCoordinates().length>1200&&tolerance<=1024;tolerance*=2)
        simplified=projection.simplify(tolerance)
      const coords=simplified.transform('EPSG:3857','EPSG:4326').getCoordinates()
      output.push(coords.map(([x,y])=>[+x.toFixed(5),+y.toFixed(5)]))
    }
    return output
  }
  async function fields(xml,points=parseRoute(xml)){
    // Prefer recorded position/time to file metadata. Untimed files use exact content.
    const timed=points.some(p=>Number.isFinite(p.time))
    const key=timed?points.map(p=>[p.seg,p.lat.toFixed(5),p.lon.toFixed(5),p.time].join(',')).join('\n'):xml
    const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(key))
    const track_key=Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('')
    return {track_key,preview:encode(points)}
  }
  return {fields,encode}
})()

function createBulkImport(shelf,getClient,getOwner,refresh){
  const panel=document.createElement('div')
  panel.id='bulkPanel'
  panel.innerHTML=`
    <fieldset id="bulkSports">
      <legend>取り込む種目</legend>
      <div></div>
      <p>種目は自動判定します。必要な種目にチェックを入れてからファイルを選んでください。</p>
    </fieldset>
    <button id="bulkChoose">走行記録をまとめて取り込む</button>
    <input id="bulkFiles" type="file" multiple hidden accept=".gpx,.fit,.zip,application/gpx+xml,application/zip">
    <details><summary>GPX・FIT・GarminのZIPに対応</summary>
      <p>Garminのデータ管理でエクスポートを申請し、届いたデータのうち「Uploaded-Files」フォルダ内のアクティビティZIPを選びます。複数選択できます。</p>
      <p>FITはGPS付きの自転車・ランニング・ウォーキング・登山をGPXに変換します。トレイルランはランニング、電動アシストは自転車に含みます。種目不明・複合種目のFITは対象外です。ZIPは端末で開き、元のFITやZIPは送信しません。原本はお手元に残してください。</p>
      <p>終了までこの画面を開いてください。中断後は同じファイルを選び直せます。登録済みの同一データはスキップします。</p>
    </details>
    <p id="bulkStatus" role="status"></p><button id="bulkStop" hidden>中断</button>
    <details id="bulkReport" hidden><summary>取り込めなかった記録</summary><ol></ol></details>`
  shelf.querySelector('#atlasOpen').after(panel)
  const $=id=>panel.querySelector('#bulk'+id)
  const input=$('Files'),choose=$('Choose'),stop=$('Stop'),status=$('Status'),report=$('Report')
  const errors=report.querySelector('ol')
  const sports=$('Sports'),labels=window.rideSports.labels
  const options=[]
  for(const sport of ['cycling','running','walking','hiking','unknown']){
    const label=document.createElement('label'),box=document.createElement('input')
    box.type='checkbox'
    box.value=sport
    box.checked=sport==='cycling'||sport==='unknown'
    label.append(box,sport==='unknown'?'種目不明のGPX':labels[sport])
    sports.querySelector('div').append(label)
    options.push(box)
  }
  const selected=()=>options.filter(box=>box.checked).map(box=>box.value)
  sports.onchange=()=>choose.disabled=!selected().length
  window.addEventListener('toge-user-change',()=>{
    for(const box of options)box.checked=box.value==='cycling'||box.value==='unknown'
    sports.onchange()
  })
  let running=null
  function reset(){
    if(running)running.cancel=true
    running=null
    sports.disabled=false
    choose.disabled=!selected().length
    stop.hidden=true
    status.textContent=''
    errors.replaceChildren()
    report.hidden=true
    input.value=''
  }
  choose.onclick=()=>{if(!running)input.click()}
  stop.onclick=()=>{
    if(!running)return
    running.cancel=true
    stop.disabled=true
    status.textContent='処理中の記録を確認して中断します…'
  }
  input.onchange=async()=>{
    const files=Array.from(input.files),uid=getOwner(),client=getClient()
    input.value=''
    const allowed=selected()
    if(!uid||running||!files.length||!allowed.length)return
    const account=document.getElementById('accountName').textContent
    const names=allowed.map(s=>s==='unknown'?'種目不明のGPX':labels[s]).join('、')
    if(!confirm('対象種目　'+names+'\n'+files.length+'ファイルを開き、'+account+' の非公開の走行記録に追加します。GPXは位置・時刻・コメントなどを含む全文、FITは走行経路をGPXに変換して送信します。ZIP内でも選んだ種目だけが対象です。続けますか？'))return
    reset()
    const job=running={cancel:false}
    const library=document.getElementById('routes')
    const onClose=()=>{job.cancel=true}
    library.addEventListener('close',onClose,{once:true})
    const current=()=>running===job&&uid===getOwner()
    const seen=new Set(),issues=[]
    let saved=0,duplicate=0,skipped=0,failed=0,scanned=0
    const counts=()=>'保存 '+saved+'件 ・ 重複 '+duplicate+'件 ・ 対象外 '+skipped+'件 ・ 失敗 '+failed+'件'
    function fail(name,why){
      failed++
      if(issues.length<50)issues.push(name+' — '+why)
    }
    sports.disabled=choose.disabled=true
    stop.hidden=stop.disabled=false
    status.textContent='ファイルを確認中…'
    try{
      // Re-selecting an archive after interruption must not resend old GPS logs.
      for(let start=0;current()&&!job.cancel;start+=500){
        const {data,error}=await client.from('ride_activities').select('track_key')
          .eq('user_id',uid).order('id').range(start,start+499)
        if(error||!data)throw Error('保存済み記録を確認できません。通信を確認して再試行してください。')
        for(const {track_key} of data)if(track_key)seen.add(track_key)
        if(data.length<500)break
      }
      if(!current())return
      for await(const file of rideFiles.read(job.cancel?[]:files)){
        if(!current()||job.cancel)break
        scanned++
        const {name,xml,sport}=file
        status.textContent=counts()+'　確認中 '+name
        if(scanned%10===0)await new Promise(resolve=>setTimeout(resolve,0))
        if(!current()||job.cancel)break
        if(file.error){fail(name,String(file.error));continue}
        if(file.skipped||!allowed.includes(sport)){skipped++;continue}
        try{
          if(!xml||/<!DOCTYPE/i.test(xml))throw Error('GPXを確認してください')
          let gpx=false
          const points=parseRoute(xml,()=>{gpx=true})
          let meters=0,prev
          for(const p of points){
            if(prev&&p.seg===prev.seg)meters+=distance(prev,p)
            prev=p
          }
          if(!gpx||!(meters>0))throw Error('距離のあるGPXが必要です')
          const time=points.find(p=>Number.isFinite(p.time))?.time
          const fields=await ridePreview.fields(xml,points)
          if(!current()||job.cancel)break
          if(seen.has(fields.track_key)){duplicate++;continue}
          const {error}=await client.from('ride_activities').insert({
            name,xml,sport,user_id:uid,route_id:null,distance_m:meters,
            started_at:time==null?null:new Date(time).toISOString(),...fields
          })
          if(error&&error.code!=='23505'){
            fail(name,'保存できません。通信・容量・ログイン状態をご確認ください')
            if(!navigator.onLine||error.code==='42501'){job.cancel=true;break}
          }else{
            seen.add(fields.track_key)
            if(error)duplicate++
            else saved++
          }
        }catch(e){fail(name,e.message||'形式を確認してください')}
        if(job.cancel||!current())break
      }
    }catch(e){fail('読み込み',e.message||'ファイルを確認してください')}
    finally{library.removeEventListener('close',onClose)}
    if(!current())return
    const message=(job.cancel?'中断しました。':!scanned&&!failed?'対象の記録がありません。':'完了。')+counts()
    running=null
    if(saved)refresh()
    if(uid!==getOwner())return
    sports.disabled=false
    choose.disabled=!selected().length
    stop.hidden=true
    status.textContent=message
    for(const issue of issues){
      const li=document.createElement('li')
      li.textContent=issue
      errors.append(li)
    }
    report.hidden=!failed
    report.querySelector('summary').textContent='取り込めなかった記録'+(failed>50?'（最初の50件）':'')
  }
  return {reset}
}
