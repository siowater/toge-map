;(() => {
  'use strict'
  // exifr 7.1.3 (MIT, vendor/exifr.LICENSE). Only pass local File objects.
  async function coordinates(file) {
    try {
      const {latitude:lat, longitude:lon} = await window.exifr.gps(file)
      if (Number.isFinite(lat) && Math.abs(lat) <= 90 &&
          Number.isFinite(lon) && Math.abs(lon) <= 180) return {lat,lon}
    } catch {
      // Missing or unreadable metadata should not prevent manual placement.
    }
    return {lat:null,lon:null}
  }

  function scale(canvas, image, bound) {
    const {naturalWidth:w, naturalHeight:h} = image
    const ratio = Math.min(1, bound / Math.max(w,h))
    canvas.width = Math.max(1, Math.round(w*ratio))
    canvas.height = Math.max(1, Math.round(h*ratio))
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = '#fff'
    ctx.fillRect(0,0,canvas.width,canvas.height)
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(image,0,0,canvas.width,canvas.height)
  }

  window.preparePhoto = async file => {
    if (!(file instanceof Blob) || !file.size) throw Error('写真ファイルが空です。')
    if (file.size > 50*1024*1024) throw Error('50MB以下の写真を選んでください。')
    const raw = new Uint8Array(await file.slice(0,16).arrayBuffer())
    const header = String.fromCharCode(...raw)
    if (!(raw[0]===255 && raw[1]===216 || header.slice(1,4)==='PNG' ||
          header.slice(8,12)==='WEBP' || header.slice(4,8)==='ftyp')) {
      throw Error('JPEG、PNG、WebPまたは対応端末のHEIC写真を選んでください。')
    }
    const url = URL.createObjectURL(file)
    const image = new Image()
    const canvas = document.createElement('canvas')
    try {
      image.src = url
      await image.decode()
      const gps = await coordinates(file)
      // Re-encoding on the canvas avoids keeping the original EXIF in the images.
      scale(canvas,image,1280)
      const blob = await new Promise(resolve => canvas.toBlob(resolve,'image/jpeg',0.84))
      if (!blob) throw Error()
      scale(canvas,image,160)
      const thumb = canvas.toDataURL('image/jpeg',0.78)
      if (!thumb.startsWith('data:image/jpeg;base64,')) throw Error()
      return {blob,thumb,...gps}
    } catch {
      throw Error('写真を読み込めませんでした。JPEG形式で保存し直してお試しください。')
    } finally {
      URL.revokeObjectURL(url)
      image.removeAttribute('src')
      canvas.width = canvas.height = 0
    }
  }
})()
