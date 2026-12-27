;(() => {
  // 短い線分を検索地点中心の平面に投影し、線分上の距離程を求める。
  function nearest(points, target, limit = Infinity) {
    const north = 6371000 * Math.PI / 180
    const east = north * Math.cos(target.lat * Math.PI / 180)
    let min = limit ** 2, result = null
    for (let i = 0; i < points.length; i++) {
      const b = points[i]
      const a = i && points[i-1].seg === b.seg ? points[i-1] : b
      const x = (a.lon - target.lon) * east
      const y = (a.lat - target.lat) * north
      const u = (b.lon - a.lon) * east
      const v = (b.lat - a.lat) * north
      const t = Math.min(1, Math.max(0, -(x*u+y*v) / (u*u+v*v || 1)))
      const error = (x+t*u)**2 + (y+t*v)**2
      if (error < min || (result === null && error === min)) {
        min = error
        result = a.d + t*(b.d-a.d)
      }
    }
    return result
  }
  window.spotDistance = (points, target) => nearest(points, target)

  // ファイルや正確な軌跡を送らず、0.01度刻みの矩形にまとめる。
  function boxes(points) {
    const ranges = new Set()
    let box
    function flush() {
      if (box) ranges.add(box.map(n => n/100).join(','))
      if (ranges.size > 64) throw Error('検索範囲が広すぎます。コースを短く分けてください')
    }
    function add(lat,lon) {
      const dx = 0.0012 / Math.max(0.01, Math.cos(lat*Math.PI/180))
      const area = [Math.floor((lat-.0012)*100), Math.floor((lon-dx)*100),
                    Math.ceil((lat+.0012)*100), Math.ceil((lon+dx)*100)]
      if (box) {
        const merged = box.map((n,i) => i < 2 ? Math.min(n,area[i]) : Math.max(n,area[i]))
        if (merged[2]-merged[0] <= 6 && merged[3]-merged[1] <= 6) {
          box = merged
          return
        }
        flush()
      }
      box = area
    }
    for (let i=0; i<points.length; i++) {
      const q = points[i]
      const p = i && points[i-1].seg === q.seg ? points[i-1] : q
      const steps = Math.max(1, Math.ceil((q.d-p.d)/2000))
      for (let k=1; k<=steps; k++) add(p.lat+(q.lat-p.lat)*k/steps,p.lon+(q.lon-p.lon)*k/steps)
    }
    flush()
    return [...ranges]
  }

  const labels = {drink:'飲料自販機',shop:'コンビニ',toilet:'トイレ'}
  function extract(points, elements) {
    const spots = []
    for (const item of elements) {
      const {lat, lon} = item.center || item
      const tags = item.tags || {}
      if (!Number.isFinite(lat) || !Number.isFinite(lon) || ['private','no'].includes(tags.access)) continue
      const type = tags.shop === 'convenience' ? 'shop' :
        tags.amenity === 'toilets' ? 'toilet' :
        tags.amenity === 'vending_machine' && /(^|;)(drinks|cold_drinks|hot_drinks|water|coffee)(;|$)/.test(tags.vending) ? 'drink' : null
      if (!type) continue
      const d = nearest(points,{lat,lon},100)
      if (d === null) continue
      const name = tags['name:ja'] || tags.name || tags.brand || labels[type]
      const comment = [tags.opening_hours, tags.fee === 'yes' && '有料',
        tags.access === 'customers' && '利用客専用'].filter(Boolean).join(' ・ ')
      spots.push({lat,lon,d,type,name,comment,manual:false,id:'osm-'+item.type+'-'+item.id})
    }
    return spots.sort((a,b) => a.d-b.d)
  }

  window.findSpots = async (points, signal) => {
    if (!points.length) return []
    const clauses = boxes(points).map(box =>
      'nwr["shop"="convenience"]('+box+');' +
      'nwr["amenity"="toilets"]('+box+');' +
      'nwr["amenity"="vending_machine"]["vending"~"drinks|water|coffee"]('+box+');'
    )
    const query = '[out:json][timeout:25];(' + clauses.join('') + ');out center 5001;'
    const request = new AbortController()
    const cancel = () => request.abort()
    if (signal?.aborted) throw new DOMException('中止','AbortError')
    signal?.addEventListener('abort',cancel,{once:true})
    const timer = setTimeout(cancel,35000)
    let data, res
    try {
      res = await fetch('https://overpass-api.de/api/interpreter', {
        method:'POST',body:new URLSearchParams({data:query}),signal:request.signal,
        credentials:'omit',referrerPolicy:'no-referrer'
      })
      if (res.ok) data = await res.json()
    } catch (error) {
      if (signal?.aborted) throw error
      throw Error('施設情報を取得できません。通信を確認し、少し待って再検索してください')
    } finally {
      clearTimeout(timer)
      signal?.removeEventListener('abort',cancel)
    }
    if (!Array.isArray(data?.elements) || data.remark)
      throw Error('施設検索サービスが混み合っています。しばらく待って再検索してください')
    if (data.elements.length > 5000) throw Error('施設が多すぎます。コースを短く分けてください')
    return extract(points,data.elements)
  }
})()
