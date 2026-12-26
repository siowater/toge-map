window.createRoutes = function (getCurrent, openRoute, notify) {
  const modal = document.createElement('dialog')
  modal.id = 'routes'
  modal.setAttribute('aria-labelledby', 'route-title')
  modal.innerHTML = `
    <form method="dialog"><button>閉じる</button></form>
    <h2 id="route-title">保存ルート</h2>
    <p>この端末のブラウザ内に保存します。サイトデータを消すとルートも消えるため、元ファイルは残してください。</p>
    <button class="store"></button>
    <output role="status"></output>
    <ul></ul>`
  const style = document.createElement('style')
  style.textContent = `
    #routes {width:440px;max-height:86dvh;padding:18px}
    #routes p {clear:both;font-size:13px;color:#456176;padding-top:8px}
    #routes button {min-height:42px;overflow-wrap:anywhere}
    #routes .store {width:100%;background:#056ab0;color:#fff}
    #routes .store:disabled {background:#eef6fc;color:#456176;cursor:default}
    #routes output {display:block;padding:10px 0;color:#155e91;font-size:13px;overflow-wrap:anywhere}
    #routes ul {margin:0;padding:0;list-style:none}
    #routes li {display:grid;grid-template-columns:1fr auto;align-items:center;
      border-top:1px solid #c4d6e3;gap:8px;padding:6px 0}
    #routes li button:first-child {border:none;text-align:left;padding:4px;min-width:0}
    #routes li button:last-child {color:#a03124;font-size:13px}`
  document.head.append(style)
  document.body.append(modal)
  const save = modal.querySelector('.store')
  const status = modal.querySelector('output')
  const list = modal.querySelector('ul')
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
    }
  }

  async function refresh(message='') {
    const names = await transact('readonly', store => store.getAllKeys())
    list.replaceChildren()
    status.textContent = message || (names.length ? 'ファイル名を押すと開きます' : '保存したルートはありません')
    for (const name of names) {
      const row = document.createElement('li')
      const load = document.createElement('button')
      const remove = document.createElement('button')
      load.textContent = name
      load.dir = 'auto'
      remove.textContent = '削除'
      remove.setAttribute('aria-label', name+' を削除')
      load.onclick = () => run(async () => {
        const route = await transact('readonly', store => store.get(name))
        if (!route) return refresh('このルートは削除されています')
        if (openRoute(route) !== false) modal.close()
      })
      remove.onclick = () => run(async () => {
        if (!confirm('「'+name+'」を端末内の一覧から削除しますか？')) return
        await transact('readwrite', store => store.delete(name))
        await refresh('削除しました')
      })
      row.append(load, remove)
      list.append(row)
    }
  }

  save.onclick = () => run(async () => {
    const current = getCurrent()
    if (!current) return
    const {name,xml} = current
    try {
      await transact('readwrite', store => store.add({name,xml}))
    } catch (error) {
      if (error?.name !== 'ConstraintError') throw error
      if (!confirm('同じ名前の「'+name+'」を上書きしますか？')) return
      await transact('readwrite', store => store.put({name,xml}))
    }
    await refresh('この端末に保存しました')
  })

  document.getElementById('saved').onclick = () => {
    const current = getCurrent()
    save.disabled = busy || !current
    save.textContent = current ? '「'+current.name+'」を保存' : 'GPX / KML を開くと保存できます'
    modal.showModal()
    if (!busy) {
      list.replaceChildren()
      status.textContent = '読み込み中…'
      run(() => refresh())
    }
  }
}
