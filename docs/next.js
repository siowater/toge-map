// Distances follow the route, not a straight line to the facility.
window.nextStops = function (items, origin, at) {
  if (!Number.isFinite(origin)) return [null, null, null]
  const start = at(origin)
  return ['drink', 'toilet', 'shop'].map(type => {
    let item = null
    for (const p of items) {
      if (p.type !== type || !Number.isFinite(p.d) || p.d <= origin) continue
      if (!item || p.d < item.d) item = p
    }
    if (!item) return null

    const remaining = item.d - origin
    const end = at(item.d)
    const valid = Number.isFinite(start?.ele) && Number.isFinite(end?.ele) &&
      start.seg != null && start.seg === end.seg
    const delta = valid ? end.ele - start.ele : null
    const grade = valid && remaining >= 10 ? 100 * delta / remaining : null
    return {item, remaining, delta, grade}
  })
}
