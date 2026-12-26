// 国土地理院 DEM10B PNG https://maps.gsi.go.jp/development/demtile.html
window.fillElevations = async function (points, signal, onProgress = () => {}) {
  const maxTiles = 128
  const groups = new Map()
  // 長距離コースはズームを下げ、同一タイルのリクエストをまとめる。
  for (let z = 14; z >= 12; z--) {
    groups.clear()
    const size = 256 * 2 ** z
    for (const p of points) {
      if (p.ele !== null || !(p.lat >= 20 && p.lat <= 46 && p.lon >= 122 && p.lon <= 154)) continue
      const x = Math.floor((p.lon + 180) / 360 * size)
      const y = Math.floor((1 - Math.asinh(Math.tan(p.lat * Math.PI / 180)) / Math.PI) * size / 2)
      const key = [z, x >> 8, y >> 8].join('/')
      if (!groups.has(key)) {
        if (groups.size === maxTiles && z > 12) break
        groups.set(key, [])
      }
      groups.get(key).push({p, offset: 4 * ((y % 256) * 256 + x % 256)})
    }
    if (groups.size < maxTiles) break
  }
  const tiles = groups.entries()
  let done = 0
  if (signal?.aborted || !groups.size) return
  onProgress(0, groups.size)
  async function worker() {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 256
    const ctx = canvas.getContext('2d', {willReadFrequently: true})
    for (const [key, samples] of tiles) {
      if (signal?.aborted) return
      const request = new AbortController()
      const cancel = () => request.abort()
      signal?.addEventListener('abort', cancel, {once: true})
      const timer = setTimeout(cancel, 12000)
      let image
      try {
        const res = await fetch('https://cyberjapandata.gsi.go.jp/xyz/dem_png/' + key + '.png',
          {signal: request.signal, credentials: 'omit', referrerPolicy: 'no-referrer'})
        if (res.ok) {
          image = await createImageBitmap(await res.blob())
          if (signal?.aborted) return
          if (image.width !== 256 || image.height !== 256) throw Error('標高タイルの寸法が不正です')
          ctx.clearRect(0, 0, 256, 256)
          ctx.drawImage(image, 0, 0)
          const rgba = ctx.getImageData(0, 0, 256, 256).data
          for (const {p, offset: i} of samples) {
            const value = (rgba[i] << 16) | (rgba[i+1] << 8) | rgba[i+2]
            if (rgba[i+3] && value !== 0x800000 && p.ele === null)
              p.ele = (value > 0x800000 ? value - 0x1000000 : value) / 100
          }
        }
      } catch {
        // 通信エラーや欠測は 0 m とせず、ほかのタイルの取得を続ける。
      } finally {
        image?.close()
        clearTimeout(timer)
        signal?.removeEventListener('abort', cancel)
      }
      if (!signal?.aborted) onProgress(++done, groups.size)
    }
  }
  await Promise.all(Array.from({length: Math.min(3, groups.size)}, worker))
}
