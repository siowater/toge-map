;(() => {
  'use strict'
  const escapes = {'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&apos;', '\r':'&#13;'}
  function xml(value) {
    return String(value ?? '')
      .replace(/[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, '')
      .replace(/[&<>"'\r]/g, c => escapes[c])
  }

  // xsd:decimal disallows exponent notation. Expand it without rounding.
  function decimal(value) {
    if (!Number.isFinite(value)) throw new TypeError('GPXの数値が不正です')
    const [mantissa, exponent] = String(Math.abs(value)).split('e')
    if (!exponent) return String(value)
    const digits = mantissa.replace('.', '')
    const pos = 1 + Number(exponent)
    const sign = value < 0 ? '-' : ''
    if (pos <= 0) return sign + '0.' + '0'.repeat(-pos) + digits
    return sign + digits.padEnd(pos, '0')
  }
  function coords(p) {
    return ' lat="' + decimal(p.lat) + '" lon="' + decimal(p.lon===180?-180:p.lon) + '"'
  }
  function kind(type) {
    const keys = typeof spotKinds === 'undefined'
      ? ['note','photo','meeting','meal','drink','shop','toilet','warning']
      : Object.keys(spotKinds)
    return keys.includes(type) ? type : 'note'
  }

  window.writeGpx = function (points, items, title, attribution=false) {
    const lines = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<gpx version="1.1" creator="Toge Map" xmlns="http://www.topografix.com/GPX/1/1">'
    ]
    if (attribution) lines.push('<metadata><desc>© OpenStreetMap contributors (ODbL)</desc><link href="https://www.openstreetmap.org/copyright"/></metadata>')
    for (const item of items) {
      lines.push('<wpt' + coords(item) + '><name>' + xml(item.name) +
        '</name><desc>' + xml(item.comment) + '</desc><type>' + xml(kind(item.type)) + '</type></wpt>')
    }
    lines.push('<trk><name>' + xml(title) + '</name>')
    let prev
    for (const p of points) {
      if (!prev || p.seg !== prev.seg) {
        if (prev) lines.push('</trkseg>')
        lines.push('<trkseg>')
      }
      const ele = Number.isFinite(p.ele) ? '<ele>' + decimal(p.ele) + '</ele>' : ''
      lines.push('<trkpt' + coords(p) + '>' + ele + '</trkpt>')
      prev = p
    }
    if (prev) lines.push('</trkseg>')
    lines.push('</trk>', '</gpx>')
    return lines.join('\n')
  }

  window.readWaypoints = function (doc) {
    const root = doc.documentElement
    if (root?.localName !== 'gpx') return []
    const items = []
    for (const node of root.children) {
      if (node.localName !== 'wpt' || node.namespaceURI !== root.namespaceURI) continue
      const lat = Number(node.getAttribute('lat')?.trim() || NaN)
      const lon = Number(node.getAttribute('lon')?.trim() || NaN)
      if (!(Math.abs(lat) <= 90 && Math.abs(lon) <= 180)) continue
      const fields = Array.from(node.children)
      const text = name => fields.find(el => el.namespaceURI === root.namespaceURI && el.localName === name)?.textContent ?? ''
      items.push({lat, lon, type:kind(text('type').trim()), name:text('name').trim() || '地点 '+(items.length+1),
        comment:text('desc') || text('cmt'), manual:false, imported:true, id:'gpx-' + items.length})
    }
    return items
  }
})()
