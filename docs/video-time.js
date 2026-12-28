;(() => {
  const decoder = new TextDecoder()
  const text = (view, start, size) => decoder.decode(new Uint8Array(view.buffer, start, size))
  const uint64 = (view, p) => view.getUint32(p)*4294967296 + view.getUint32(p+4)

  // Read only container headers, the movie creation field and small metadata atoms.
  // Even a multi-GB mdat preceding moov costs one header read.
  async function read(file) {
    let budget = 512, remaining = 2*1024*1024, fallback = null, durationSec = null, date = null
    const view = async (start,n) => new DataView(await file.slice(start,start+n).arrayBuffer())
    async function scan(start,end,level) {
      for(let p=start; p+8<=end;) {
        if(--budget<0) return null
        const header = await view(p,8)
        let size = header.getUint32(0), payload = p+8
        const type = text(header,4,4)
        if(size===1) {
          if(payload+8>end) return null
          size = uint64(await view(payload,8),0)
          payload += 8
        } else if(!size) size = end-p
        if(size<payload-p || size>end-p) return null
        p += size
        const length = p-payload
        if((level===0 && type==='moov') || (level===1 && type==='udta')) {
          await scan(payload,p,level+1)
        } else if(type==='meta' && length<=remaining) {
          remaining -= length
          date = date ?? creationDate(await view(payload,length))
        } else if(level===1 && type==='mvhd' && length>=8) {
          const v = await view(payload,Math.min(32,length))
          const version = v.getUint8(0)
          const seconds = version===0 ? v.getUint32(4) :
            version===1 && length>=12 ? uint64(v,4) : 0
          const scaleAt = version===0 ? 12 : 20
          if(version<=1 && length>=(version===0 ? 20 : 32)) {
            const scale = v.getUint32(scaleAt)
            const ticks = version===0 ? v.getUint32(scaleAt+4) : uint64(v,scaleAt+4)
            if(scale && ticks>0 && ticks<(version===0 ? 4294967295 : Number.MAX_SAFE_INTEGER)) durationSec = ticks/scale
          }
          const ms = (seconds-2082844800)*1000 // QuickTime epoch 1904-01-01
          if(ms>0 && Number.isFinite(new Date(ms).getTime())) fallback = ms
        }
      }
      return null
    }
    try {
      await scan(0,file.size,0)
      if(date!==null) return {time:date, source:'撮影日時',durationSec}
      return fallback===null && !durationSec ? null : {time:fallback, source:fallback?'動画の作成日時':'',durationSec}
    } catch { return null }
  }

  // QuickTime meta omits the version/flags prefix of ISO BMFF meta.
  function creationDate(v) {
    function* boxes(start,end) {
      for(let p=start;p+8<=end;) {
        const size = v.getUint32(p)
        if(size<8 || size>end-p) return
        yield {type:text(v,p+4,4),index:v.getUint32(p+4),body:p+8,end:p+size}
        p += size
      }
    }
    let key = 0, items
    const offset = v.byteLength>=4 && v.getUint32(0)===0 ? 4 : 0
    for(const box of boxes(offset,v.byteLength)) {
      if(box.type==='ilst') items = box
      if(box.type!=='keys') continue
      let i = 0
      for(const k of boxes(box.body+8,box.end)) {
        i++
        if(k.type==='mdta' && text(v,k.body,k.end-k.body)==='com.apple.quicktime.creationdate') key = i
      }
    }
    if(!key || !items) return null
    for(const item of boxes(items.body,items.end)) {
      if(item.index!==key) continue
      for(const data of boxes(item.body,item.end)) {
        const n = data.end-data.body-8
        if(data.type!=='data' || n<1 || n>128) continue
        const value = text(v,data.body+8,n).replace(/\0+$/,'').trim()
        if(!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:?\d\d)$/.test(value)) continue
        const ms = Date.parse(value.replace(/([+-]\d\d)(\d\d)$/,'$1:$2'))
        if(Number.isFinite(ms)) return ms
      }
    }
    return null
  }

  // Interpolate both endpoints within one uninterrupted, unambiguous track.
  function locate(points,startMs,durationSec) {
    if(!Number.isFinite(startMs) || !Number.isFinite(durationSec) || durationSec<=0) return null
    const stopMs = startMs+durationSec*1000
    let start = null, result = null, first
    for(let i=1;i<points.length;i++) {
      const a = points[i-1], b = points[i], dt = b.time-a.time
      // A clock reversal can make a later edge appear to cover the same start.
      if(a.seg===b.seg && Number.isFinite(a.time) && Number.isFinite(b.time) &&
        dt<0) return null
      if(a.seg!==b.seg || !Number.isFinite(a.time) || !Number.isFinite(b.time) ||
        dt<=0 || dt>60000 || !Number.isFinite(a.d) || !Number.isFinite(b.d) || b.d<a.d) {
        start = null
        continue
      }
      const at = ms => a.d+(b.d-a.d)*((ms-a.time)/dt)
      if(a.time<=startMs && startMs<b.time) {
        start = at(startMs)
        first = i
      }
      if(start!==null && stopMs<=b.time) {
        const end = at(stopMs)
        if(result || end<=start) return null
        result = {start,end,first,last:i}
        start = null
      }
    }
    return result
  }
  function match(points,startMs,durationSec) {
    const clip = locate(points,startMs,durationSec)
    return clip && {start:clip.start,end:clip.end}
  }

  // Build only once per clip. Both playback and scrubbing use a binary search.
  function timeline(points,range,startMs,durationSec) {
    if(!Number.isFinite(durationSec) || durationSec<=0 ||
      !Number.isFinite(range?.start) || !Number.isFinite(range.end) || range.start>=range.end) return null
    const times = [0], distances = [range.start]
    if(startMs!=null) {
      const clip = locate(points,startMs,durationSec)
      if(!clip || clip.start!==range.start || clip.end!==range.end) return null
      for(let i=clip.first;i<clip.last;i++) {
        times.push((points[i].time-startMs)/1000)
        distances.push(points[i].d)
      }
    }
    times.push(durationSec)
    distances.push(range.end)
    function interpolate(x,y,value) {
      let lo=0, hi=x.length-1
      if(value>=x[hi]) return y[hi]
      if(!(value>x[0])) return y[0]
      // At a stop, seek to the first frame at that location.
      while(hi-lo>1) {
        const mid=(hi+lo)>>1
        if(x[mid]<value) lo=mid
        else hi=mid
      }
      return y[lo]+(y[hi]-y[lo])*((value-x[lo])/(x[hi]-x[lo]))
    }
    return {
      distance:sec=>interpolate(times,distances,sec),
      seconds:d=>interpolate(distances,times,d)
    }
  }
  window.rideTime = {read,match,timeline}
})()
