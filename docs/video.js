'use strict'
function createClips(map,profile,route,begin,finish){
  const $=id=>document.getElementById(id)
  const dialog=$('videoDialog'), album=$('photoAlbum'), input=$('videoFile')
  const player=$('clipPlayer'), apply=$('videoApply'), manual=$('videoManual')
  const bar=$('videoBar'), picking=$('videoPicking'), confirm=$('videoConfirm')
  const status=text=>$('clipStatus').textContent=text
  const describe=r=>{
    const digits=r.end-r.start<100?3:2
    return (r.start/1000).toFixed(digits)+' – '+(r.end/1000).toFixed(digits)+' km'
  }
  let url,auto,shown,selected,loading
  const dock=$('videoDock'),toggle=$('videoToggle')
  let timeline,recordedAt,duration,frame,dragging=false,resume=false,previous=-1
  function hint(){
    if(dock.hidden)return ''
    return (shown===auto?'走行時刻と連動':'手動区間・等速推定')+' ｜ グラフをなぞって再生位置を変更'
  }
  function move(seconds){
    if(!timeline||dock.hidden||!Number.isFinite(seconds))return
    const d=timeline.distance(seconds)
    if(previous===d)return
    previous=d
    profile.followClip(d)
    finish(d)
  }
  function update(){
    if(!dragging)move(player.currentTime)
  }
  function tick(){
    frame=0
    if(dock.hidden||dragging)return
    update()
    if(!player.paused&&!player.ended)frame=requestAnimationFrame(tick)
  }
  player.addEventListener('play',()=>{
    if(!frame&&!dock.hidden)tick()
  })
  for(const event of ['pause','seeking','seeked','timeupdate','ended'])player.addEventListener(event,update)
  function seek(d,phase='end'){
    if(!timeline||dock.hidden)return false
    if(phase==='move'&&!dragging){
      dragging=true
      resume=!player.paused
      player.pause()
    }
    if(phase!=='cancel'){
      const t=timeline.seconds(d)
      player.currentTime=t
      move(t)
    }
    if(phase!=='move'&&dragging){
      dragging=false
      if(resume)player.play().catch(()=>{})
      resume=false
    }
    return true
  }
  function display(active){
    cancelAnimationFrame(frame)
    frame=0
    previous=-1
    dragging=resume=false
    player.pause()
    dock.hidden=!active
    document.querySelector('main').classList.toggle('clipSync',active)
    toggle.textContent=active?'地図のみ':'動画を表示'
    profile.setScrub(active?seek:null)
    map.setSync(active)
    if(active){
      if(player.parentNode!==dock)dock.append(player)
      map.focusClip()
      profile.focusClip()
      update()
    }
  }
  toggle.onclick=()=>{
    const active=dock.hidden
    display(active)
    if(!active)finish(timeline.distance(player.currentTime))
  }
  function clear(){
    if(!url)return
    clearTimeout(loading)
    const wasActive=!dock.hidden
    display(false)
    if(wasActive)finish(shown.start)
    toggle.hidden=true
    timeline=null
    dialog.close()
    player.onloadedmetadata=player.onerror=null
    player.removeAttribute('src')
    player.load()
    $('clipPreview').append(player)
    URL.revokeObjectURL(url)
    url=auto=shown=selected=null
    picking.hidden=bar.hidden=true
    map.clip(null)
    profile.clip(null)
    $('videoPlay').textContent=''
    $('clipName').textContent=''
    $('clipMeta').textContent=''
    status('')
  }
  function selection(a,b){
    if(picking.hidden)return
    selected=a&&b&&a.seg===b.seg&&b.d>a.d?{start:a.d,end:b.d}:null
    confirm.disabled=!selected
    picking.firstElementChild.textContent=selected?describe(selected):
      a&&b?'同じ連続区間を選択':'グラフで撮影区間を選択'
  }
  function mark(range){
    const lo=at(range.start),hi=at(range.end)
    // Distance alone is ambiguous on the shared boundary of two GPX segments.
    if(lo.seg!==hi.seg || !Number.isFinite(range.end))return status('記録の切れ目を避けて選んでください。')
    shown=range
    dialog.close()
    picking.hidden=true
    bar.hidden=false
    map.clip(lo,hi)
    profile.clip(range)
    timeline=player.hidden?null:rideTime.timeline(route(),range,range===auto?recordedAt:null,duration)
    toggle.hidden=!timeline
    if(timeline){
      player.currentTime=0
      display(true)
    }else{
      finish(range.start)
      $('videoFocus').click()
    }
    $('videoPlay').textContent='撮影区間 '+describe(range)
    $('videoPlay').title='撮影区間を変更・解除'
    status((shown===auto?'時刻から推定':'手動で指定')+'　'+describe(shown))
  }
  $('videoFocus').onclick=()=>{
    if(!shown)return
    map.focusClip()
    profile.focusClip()
  }
  $('videoPlay').onclick=()=>{player.pause();dialog.showModal()}
  $('videoRemove').onclick=()=>{const d=shown?.start;clear();profile.resetZoom();if(d!=null)finish(d)}
  dialog.addEventListener('close',()=>{
    player.pause()
    if(!shown && picking.hidden && !dialog.open)clear()
  })
  manual.onclick=()=>{
    display(false)
    picking.hidden=false
    bar.hidden=true
    dialog.close()
    begin()
    profile.resetZoom()
  }
  $('videoCancel').onclick=()=>{
    picking.hidden=true
    bar.hidden=!shown
    if(timeline)display(true)
    else finish(shown?.start||0)
    dialog.showModal()
  }
  confirm.onclick=()=>{if(selected)mark(selected)}
  apply.onclick=()=>{if(auto)mark(auto)}
  // Pause behind the album, help and other modal sheets.
  document.addEventListener('focusin',e=>{
    if(!dock.hidden && e.target.closest('dialog'))player.pause()
  })
  $('videoAdd').onclick=()=>input.click()
  input.onchange=()=>{
    const file=input.files[0]
    input.value=''
    if(!file)return
    album.close()
    clear()
    const src=url=URL.createObjectURL(file)
    $('clipName').textContent=file.name
    $('clipMeta').textContent=''
    apply.hidden=true
    manual.disabled=true
    status('動画の長さと撮影日時を確認中…')
    dialog.showModal()
    const stamp=rideTime.read(file).catch(()=>null)
    player.hidden=false
    const inspect=async playable=>{
      if(src!==url)return
      clearTimeout(loading)
      const info=await stamp
      if(url!==src||shown)return
      playable=playable && !player.error && player.videoWidth>0
      const seconds=playable?player.duration:info?.durationSec
      player.hidden=!playable
      if(!Number.isFinite(seconds)||seconds<=0||(!playable && file.type && !file.type.startsWith('video/'))){
        status('動画を読み込めません。端末で再生できるMOVまたはMP4を選んでください。')
        apply.hidden=manual.disabled=true
        auto=null
        return
      }
      recordedAt=info?.time
      duration=seconds
      manual.disabled=false
      const length=Math.round(seconds)
      $('clipMeta').textContent=Math.floor(length/60)+'分'+length%60+'秒'+
        (info?.time?'　'+info.source+' '+new Date(info.time).toLocaleString('ja-JP'):'')
      const points=route()
      auto=info && rideTime.match(points,info.time,seconds)
      if(auto&&at(auto.start).seg!==at(auto.end).seg)auto=null
      if(auto){
        status('推定区間　'+describe(auto)+'。編集済みの動画や時計のずれで位置が異なる場合は、手動で選べます。')
        apply.hidden=false
      }else{
        const why=!points.some(p=>Number.isFinite(p.time))?'ルートに走行時刻がありません。':
          !info?.time?'動画の撮影日時が不明です。':'動画と連続した走行時刻を照合できません。'
        status(why+'グラフで撮影区間を選んでください。')
      }
      if(!playable)$('clipMeta').textContent+=' ／ この端末では再生できません（区間表示のみ）'
    }
    loading=setTimeout(()=>inspect(false),15000)
    player.onerror=()=>inspect(false)
    player.onloadedmetadata=()=>inspect(true)
    player.src=src
  }
  return {clear,selection,seek,hint}
}
