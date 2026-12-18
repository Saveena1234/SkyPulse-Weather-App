// Python service (weather + insights) and Java service (SQL storage)
const PY = 'http://localhost:8000'
const JAVA = 'http://localhost:8080/api'

async function j(url, opt) {
  const r = await fetch(url, opt)
  if (!r.ok) {
    let m = r.statusText
    try { const b = await r.json(); m = b.detail || b.message || m } catch { /* ignore */ }
    throw new Error(m)
  }
  return r.status === 204 ? null : r.json()
}
const post = (u, b) => j(u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) })
const body = p => ({ name: p.name, country: p.country || '', lat: p.lat, lon: p.lon })

export const searchPlaces = q => j(`${PY}/search?q=${encodeURIComponent(q)}`)
export const weather = p => j(`${PY}/weather?lat=${p.lat}&lon=${p.lon}`)
export const favorites = () => j(`${JAVA}/favorites`)
export const addFavorite = p => post(`${JAVA}/favorites`, body(p))
export const deleteFavorite = id => j(`${JAVA}/favorites/${id}`, { method: 'DELETE' })
export const history = () => j(`${JAVA}/history`)
export const addHistory = p => post(`${JAVA}/history`, body(p))
export const clearHistory = () => j(`${JAVA}/history`, { method: 'DELETE' })
export const stats = () => j(`${JAVA}/stats`)
