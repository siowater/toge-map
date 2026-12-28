'use strict'

window.createBackup = function (transact) {
  const keyPattern = /^toge\.spots\.v1\.[0-9a-f]{64}$/
  const conflict = '保存地点が別の画面で変更されました。内容を確認してもう一度お試しください'
  function check(ok, message='峠マップのバックアップ形式ではありません') {
    if (!ok) throw Error(message)
  }
  function record(value, fields) {
    check(value && typeof value === 'object' &&
      [Object.prototype,null].includes(Object.getPrototypeOf(value)))
    if (fields) check(Object.keys(value).length === fields.length &&
      fields.every(field => Object.hasOwn(value,field)))
  }
  function nonempty(text) {
    return typeof text === 'string' && text.trim() && !text.includes('\0')
  }
  function validateSpots(list) {
    check(Array.isArray(list))
    for (const p of list) {
      record(p,['id','name','manual','lat','lon','d','type','comment'])
      check(p.manual === true && nonempty(p.id) && nonempty(p.name) &&
        typeof p.comment === 'string' && !p.comment.includes('\0') &&
        typeof p.type === 'string' && Object.hasOwn(spotKinds,p.type) &&
        Number.isFinite(p.lat) && Math.abs(p.lat)<=90 &&
        Number.isFinite(p.lon) && Math.abs(p.lon)<=180 &&
        Number.isFinite(p.d) && p.d>=0, '手動地点に不正なデータがあります')
    }
    return list
  }
  function validate(data) {
    record(data,['format','version','routes','spots'])
    check(data.format==='toge-map' && data.version===1 && Array.isArray(data.routes))
    record(data.spots)
    const names = new Set()
    for (const r of data.routes) {
      record(r)
      if (Object.hasOwn(r,'createdAt')) {
        record(r,['name','xml','createdAt'])
        const date = new Date(r.createdAt)
        check(typeof r.createdAt==='string' && Number.isFinite(date.getTime()) &&
          date.toISOString()===r.createdAt,'ルートの登録日が不正です')
      } else record(r,['name','xml'])
      check(nonempty(r.name) && nonempty(r.xml), 'ルート名またはファイルの内容が空です')
      check(!names.has(r.name), 'バックアップに同じ名前のルートが複数あります')
      names.add(r.name)
      const path = parseRoute(r.xml)
      let length = 0
      for (let i=1; i<path.length; i++) {
        if (path[i-1].seg===path[i].seg) length += distance(path[i-1],path[i])
      }
      check(Number.isFinite(length) && length>0, '距離のある経路が見つかりません')
    }
    for (const [key,list] of Object.entries(data.spots)) {
      check(keyPattern.test(key), '地点の保存先が不正です')
      validateSpots(list)
    }
    return data
  }
  async function exportData() {
    const routes = await transact('readonly', store=>store.getAll())
    const spots = {}
    for (let i=0; i<localStorage.length; i++) {
      const key = localStorage.key(i)
      if (keyPattern.test(key)) spots[key] = JSON.parse(localStorage.getItem(key))
    }
    return validate({format:'toge-map',version:1,routes,spots})
  }

  const identity = p=>JSON.stringify([p.lat,p.lon,p.type,p.name,p.comment])
  function plan(data,keys) {
    const names = new Set(keys)
    const routes = data.routes.filter(r=>!names.has(r.name))
    const counts = {routes:routes.length,spots:0,skippedRoutes:data.routes.length-routes.length,skippedSpots:0}
    const changes = []
    for (const [key,list] of Object.entries(data.spots)) {
      const before = localStorage.getItem(key)
      const current = before===null ? [] : validateSpots(JSON.parse(before))
      const ids = new Set(current.map(p=>p.id))
      const seen = new Set(current.map(identity))
      const size = current.length
      for (const p of list) {
        const value = identity(p)
        if (ids.has(p.id) || seen.has(value)) {
          counts.skippedSpots++
          continue
        }
        ids.add(p.id)
        seen.add(value)
        current.push(p)
        counts.spots++
      }
      if (current.length!==size) changes.push({key,before,after:JSON.stringify(current)})
    }
    return {routes,counts,changes}
  }
  async function inspect(data) {
    const snapshot = structuredClone(validate(data))
    return plan(snapshot,await transact('readonly',store=>store.getAllKeys())).counts
  }
  async function restore(data) {
    const snapshot = structuredClone(validate(data))
    const written = []
    let counts, failure
    try {
      await transact('readwrite',store=>{
        const names = store.getAllKeys()
        function guard(action) {
          return () => {
            try { action() }
            catch (error) {
              failure = error
              store.transaction.abort()
            }
          }
        }
        names.onsuccess = guard(()=>{
          // 同じトランザクション内で重複を再確認し、既存ルートを上書きしない。
          const pending = plan(snapshot,names.result)
          counts = pending.counts
          let last
          for (const route of pending.routes) last = store.add(route)
          function writeSpots() {
            for (const change of pending.changes) {
              check(localStorage.getItem(change.key)===change.before,conflict)
              localStorage.setItem(change.key,change.after)
              written.push(change)
            }
          }
          if (last) last.onsuccess = guard(writeSpots)
          else writeSpots()
        })
        return names
      })
      return counts
    } catch (error) {
      // IDB の中止では localStorage は戻らない。今回書いた値だけを戻す。
      let incomplete = false
      for (const {key,before,after} of written.reverse()) {
        try {
          if (localStorage.getItem(key)!==after) incomplete=true
          else if (before===null) localStorage.removeItem(key)
          else localStorage.setItem(key,before)
        } catch { incomplete=true }
      }
      check(!incomplete,'一部の地点を元に戻せませんでした。保存内容をご確認ください')
      throw failure || error || Error('バックアップの復元を中止しました')
    }
  }
  return {exportData,inspect,restore}
}
