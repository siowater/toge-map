window.createRoutes = function (getCurrent, openRoute, notify) {
  const modal = document.createElement('dialog')
  modal.id = 'routes'
  modal.setAttribute('aria-labelledby', 'route-title')
  modal.innerHTML = `
    <div class="libraryTop"><h2 id="route-title">マイページ</h2>
      <form method="dialog"><button>閉じる</button></form></div>
    <div id="accountHost"></div>
    <div id="localShelf">
    <div class="localHeading"><h3>この端末のルート</h3><span id="localCount"></span></div>
    <p>このブラウザに保存します。サイトデータを消すとルートも消えるため、元ファイルは残してください。</p>
    <button class="store"></button>
    <input id="routeSearch" type="search" placeholder="ルート名で検索" aria-label="この端末のルート名で検索" autocomplete="off">
    <output id="routeStatus" role="status"></output>
    <ul id="localList"></ul>
    <div id="backupBox">
      <h3>データの引っ越し</h3>
      <p>保存済みルートと手動地点・コメントをまとめます。写真・写真コメント、未保存の経路、施設の検索結果は含みません。位置情報を含むので、ファイルは自分で保管してください。</p>
      <div class="backupButtons">
        <button id="backupExport">バックアップ作成</button>
        <button id="backupImport">ファイルから復元</button>
      </div>
      <input id="backupFile" type="file" accept=".json,application/json" hidden>
      <div id="backupMessage" role="status"></div>
      <div id="backupReview" hidden>
        <p>同じ名前のルートと重複地点は上書きしません。手動地点は同じ経路を開くと表示されます。</p>
        <div class="backupButtons"><button id="backupCancel">キャンセル</button><button id="backupApply">追加して復元</button></div>
      </div>
    </div>
    </div>`
  document.body.append(modal)
  const save = modal.querySelector('.store')
  const status = modal.querySelector('#routeStatus')
  const list = modal.querySelector('#localList')
  const unavailable = 'このブラウザでは端末内保存を利用できません。サイトデータの設定を確認してください'

  function transact(mode, operation) {
    return new Promise((resolve, reject) => {
      if (!window.indexedDB) return reject(new Error(unavailable))
      const req = indexedDB.open('touge-map-routes', 1)
      req.onupgradeneeded = () => req.result.createObjectStore('routes', {keyPath:'name'})
      req.onerror = req.onblocked = () => reject(new Error(unavailable))
      req.onsuccess = () => {
        const db = req.result
        try {
          const tx = db.transaction('routes', mode)
          const action = operation(tx.objectStore('routes'))
          tx.oncomplete = () => resolve(action.result)
          tx.onabort = () => reject(tx.error)
        } catch (error) {
          reject(error)
        } finally {
          db.close()
        }
      }
    })
  }

  let busy = false
  async function run(task) {
    if (busy) return
    busy = true
    save.disabled = true
    list.inert = true
    box.inert = true
    try {
      await task()
    } catch (error) {
      const message = error?.name === 'QuotaExceededError' ? '保存容量が足りません。端末の空き容量を確認してください'
        : error?.name === 'Error' ? error.message : '端末内のルートを処理できません。空き容量やブラウザの設定を確認してください'
      status.textContent = message
      notify(message)
    } finally {
      busy = false
      save.disabled = !getCurrent()
      list.inert = false
      box.inert = false
    }
  }

  const search = modal.querySelector('#routeSearch')
  const count = modal.querySelector('#localCount')
  const normalize = s => s.normalize('NFKC').toLowerCase()
  function filterRows() {
    const query = normalize(search.value.trim())
    let shown = 0
    for (const row of list.children) {
      row.hidden = !normalize(row.dataset.name).includes(query)
      if (!row.hidden) shown++
    }
    count.textContent = (query ? shown+' / ' : '')+list.children.length+'件'
    status.textContent = !list.children.length ? '保存したルートはありません' :
      shown ? '' : '該当するルートがありません'
  }
  search.oninput = filterRows
  function open(record) {
    if (openRoute(record) !== false) modal.close()
  }
  const get = name => transact('readonly', store => store.get(name))
  async function refresh(message='') {
    const records = await transact('readonly', store => store.getAll())
    records.sort((a,b) => (Date.parse(b.createdAt)||0)-(Date.parse(a.createdAt)||0))
    const rows = document.createDocumentFragment()
    for (const record of records) {
      const {name} = record
      const row = document.createElement('li')
      row.dataset.name = name
      const load = window.routeCard(record)
      const upload = document.createElement('button')
      upload.hidden = true
      upload.className = 'cloudUpload'
      upload.dataset.name = name
      upload.textContent = '計画ルートに保存'
      const remove = document.createElement('button')
      remove.className = 'localRemove'
      remove.textContent = '削除'
      remove.setAttribute('aria-label', name+' を削除')
      load.onclick = () => run(async () => {
        const route = await get(name)
        if (!route) return refresh('このルートは削除されています')
        open(route)
      })
      remove.onclick = () => run(async () => {
        if (!confirm('「'+name+'」を端末内の一覧から削除しますか？')) return
        await transact('readwrite', store => store.delete(name))
        await refresh('削除しました')
      })
      row.append(load,upload,remove)
      rows.append(row)
    }
    list.replaceChildren(rows)
    filterRows()
    if (message) status.textContent = message
    window.dispatchEvent(new Event('routes-refreshed'))
  }
  window.routeLibrary = {get,open,refresh}

  save.onclick = () => run(async () => {
    const current = getCurrent()
    if (!current) return
    const {name,xml} = current
    try {
      await transact('readwrite', store => store.add({name,xml,createdAt:new Date().toISOString()}))
    } catch (error) {
      if (error?.name !== 'ConstraintError') throw error
      if (!confirm('同じ名前の「'+name+'」を上書きしますか？')) return
      await transact('readwrite', store => {
        const previous = store.get(name)
        previous.onsuccess = () => {
          const route = {name,xml}
          if (previous.result?.createdAt) route.createdAt = previous.result.createdAt
          if (!previous.result) route.createdAt = new Date().toISOString()
          store.put(route)
        }
        return previous
      })
    }
    search.value = ''
    await refresh('この端末に保存しました')
  })

  const box = modal.querySelector('#backupBox')
  const message = box.querySelector('#backupMessage')
  const review = box.querySelector('#backupReview')
  const file = box.querySelector('#backupFile')
  const backup = window.createBackup(transact)
  let candidate
  function clearReview(text='') {
    candidate = null
    review.hidden = true
    message.textContent = text
  }
  function summary(result) {
    return 'ルート '+result.routes+'件・地点 '+result.spots+'件'
      +'（重複などで除外 '+(result.skippedRoutes+result.skippedSpots)+'件）'
  }
  function action(task) {
    run(async () => {
      try { await task() }
      catch (e) {
        clearReview(e?.name==='QuotaExceededError' ? '端末の空き容量が不足しています。' :
          e?.name==='Error' ? e.message : '処理できませんでした。ファイルと端末の保存設定を確認してください。')
      }
    })
  }
  modal.addEventListener('close',()=>clearReview())
  box.querySelector('#backupExport').onclick = () => action(async () => {
    clearReview('データを確認しています…')
    const data = await backup.exportData()
    const n = Object.values(data.spots).reduce((total,group)=>total+group.length,0)
    if (!data.routes.length && !n) return clearReview('保存したルート・地点がありません。')
    const blob = new Blob([JSON.stringify(data)], {type:'application/json'})
    const link = document.createElement('a')
    link.href = URL.createObjectURL(blob)
    link.download = '峠マップ-'+new Date().toISOString().slice(0,19).replace(/:/g,'-')+'.json'
    box.append(link)
    link.click()
    link.remove()
    setTimeout(()=>URL.revokeObjectURL(link.href),60000)
    clearReview('ルート '+data.routes.length+'件・地点 '+n+'件。ダウンロード先を確認してください。')
  })
  box.querySelector('#backupImport').onclick = () => file.click()
  file.onchange = () => {
    const selected = file.files[0]
    file.value = ''
    if (!selected) return
    action(async () => {
      clearReview('ファイルを確認しています…')
      let data
      try { data = JSON.parse(await selected.text()) }
      catch { throw Error('峠マップのバックアップファイル（JSON）を選んでください。') }
      const result = await backup.inspect(data)
      if (!result.routes && !result.spots) return clearReview('追加できるデータはありません。'+summary(result))
      if (!modal.open) return
      candidate = data
      message.textContent = selected.name+'\n追加予定　'+summary(result)
      review.hidden = false
      review.scrollIntoView({block:'nearest'})
    })
  }
  box.querySelector('#backupCancel').onclick = () => clearReview('復元をキャンセルしました。')
  box.querySelector('#backupApply').onclick = () => action(async () => {
    if (!candidate) return
    const data = candidate
    clearReview('復元しています…')
    const result = await backup.restore(data)
    window.dispatchEvent(new Event('toge-restored'))
    clearReview('復元しました。'+summary(result))
    await refresh()
  })

  document.getElementById('saved').onclick = () => {
    const current = getCurrent()
    save.disabled = busy || !current
    save.textContent = current ? '「'+current.name+'」を保存' : 'GPX / KML を開くと保存できます'
    if(currentFile?.activityId)save.textContent='走行記録はクラウドで管理しています'
    search.value = ''
    modal.showModal()
    window.dispatchEvent(new Event("library-open"))
    modal.scrollTop = 0
    if (!busy) {
      list.replaceChildren()
      status.textContent = '読み込み中…'
      run(() => refresh())
    }
  }
}
