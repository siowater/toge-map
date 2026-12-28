'use strict'

window.photoStore = (() => {
  const unavailable = '写真の保存領域を開けません。ブラウザのサイトデータ設定をご確認ください。'
  function transaction(mode, action) {
    return new Promise((resolve, reject) => {
      const fail = error => reject(new Error(error?.name === 'QuotaExceededError'
        ? '写真の保存容量が不足しています。端末の空き容量を確認してください。'
        : '写真データを処理できませんでした。もう一度お試しください。'))
      let request
      try {
        request = indexedDB.open('toge-map-photos', 1)
      } catch {
        reject(new Error(unavailable))
        return
      }
      request.onupgradeneeded = () => {
        const store = request.result.createObjectStore('photos', {keyPath:['routeKey', 'id']})
        store.createIndex('routeKey', 'routeKey')
      }
      let blocked = false
      request.onblocked = () => {
        blocked = true
        reject(new Error('ほかの峠マップの画面を閉じてから再度お試しください。'))
      }
      request.onerror = () => reject(new Error(unavailable))
      request.onsuccess = () => {
        const db = request.result
        try {
          if (blocked) return
          const tx = db.transaction('photos', mode)
          const operation = action(tx.objectStore('photos'))
          tx.oncomplete = () => resolve(operation.result)
          tx.onabort = () => fail(tx.error || operation.error)
        } catch (error) {
          fail(error)
        } finally {
          db.close()
        }
      }
    })
  }

  function checkRoute(routeKey) {
    if (typeof routeKey !== 'string' || !routeKey) throw new Error('先にルートを開いてください。')
  }

  return {
    async list(routeKey) {
      checkRoute(routeKey)
      const items = await transaction('readonly', store => store.index('routeKey').getAll(IDBKeyRange.only(routeKey)))
      return items.map(({blob, mime, ...rest}) => ({...rest, blob:new Blob([blob], {type:mime || 'image/jpeg'})}))
    },
    async put(record) {
      checkRoute(record?.routeKey)
      // WebKit の一部環境では Blob を直接 IndexedDB に書き込めない。
      let bytes
      try { bytes = await record.blob.arrayBuffer() }
      catch { throw new Error('写真を保存する準備ができませんでした。') }
      const value = {...record, blob:bytes, mime:record.blob.type}
      return transaction('readwrite', store => store.put(value))
    },
    async remove(routeKey, id) {
      checkRoute(routeKey)
      return transaction('readwrite', store => store.delete([routeKey, id]))
    }
  }
})()
