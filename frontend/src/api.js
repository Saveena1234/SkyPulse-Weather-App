// Two modes, chosen automatically:
//  - "full"    : running on localhost -> Python (8000) + Java/SQL (8080) services
//  - "browser" : deployed online (e.g. Vercel) -> Open-Meteo directly, favourites/history in localStorage
const here = typeof location !== 'undefined' ? location.hostname : 'localhost'
export const MODE = ['localhost', '127.0.0.1'].includes(here) ? 'full' : 'browser'

const PY = 'http://localhost:8000'
const JAVA = 'http://localhost:8080/api'
const GEO = 'https://geocoding-api.open-meteo.com/v1/search'
const FC = 'https://api.open-meteo.com/v1/forecast'

async function j(url, opt) {
  let r
  try { r = await fetch(url, opt) } catch { throw new Error('Failed to fetch') }
  if (!r.ok) {
    let m = r.statusText
    try { const b = await r.json(); m = b.detail || b.message || b.reason || m } catch { /* ignore */ }
    throw new Error(m)
  }
  return r.status === 204 ? null : r.json()
}
const post = (u, b) => j(u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) })
const body = p => ({ name: p.name, country: p.country || '', lat: p.lat, lon: p.lon })

// ---------- Browser-mode engine (same logic as backend-python/main.py) ----------
const ACT = {
  Running: { icon: '🏃', ideal: 12, tol: 10, wind: 25 },
  Cycling: { icon: '🚴', ideal: 18, tol: 10, wind: 20 },
  Picnic: { icon: '🧺', ideal: 24, tol: 8, wind: 18 },
  Stargazing: { icon: '🔭', ideal: 15, tol: 15, wind: 30, night: true },
}
export function score(a, h) {
  let s = 100
  s -= Math.min(50, (Math.abs(h.temp - a.ideal) / a.tol) * 25)
  s -= h.rain * 0.5
  s -= Math.max(0, h.wind - a.wind) * 1.5
  s -= a.night ? h.cloud * 0.6 : Math.max(0, h.uv - 6) * 5
  return Math.max(0, Math.min(100, Math.round(s)))
}
export function plan(hours) {
  const out = []
  for (const [name, a] of Object.entries(ACT)) {
    let best = null
    for (const h of hours) {
      const hr = +h.time.slice(11, 13)
      if (!(a.night ? hr >= 21 || hr <= 4 : hr >= 6 && hr <= 21)) continue
      const s = score(a, h)
      if (!best || s > best.s) best = { s, h }
    }
    if (!best) continue
    const { s, h } = best, why = []
    if (h.rain >= 40) why.push(`${h.rain}% chance of rain`)
    if (h.wind > a.wind) why.push('windy')
    if (h.uv >= 8 && !a.night) why.push('high UV')
    if (Math.abs(h.temp - a.ideal) > a.tol) why.push('temperature far from ideal')
    if (a.night && h.cloud >= 50) why.push('cloudy sky')
    out.push({ name, icon: a.icon, score: s, label: s >= 75 ? 'Great' : s >= 50 ? 'Okay' : 'Poor', bestTime: h.time.slice(11, 16), reason: why.join(', ') || 'Conditions look comfortable' })
  }
  return out
}
export function makeAlerts(c, hours) {
  const out = []
  if (hours.slice(0, 6).some(h => h.rain >= 60)) out.push({ level: 'warn', text: 'Rain likely within the next 6 hours.' })
  if (Math.max(...hours.map(h => h.uv)) >= 8) out.push({ level: 'warn', text: 'High UV expected today. Use sun protection.' })
  if (c.apparent_temperature >= 35) out.push({ level: 'warn', text: 'It feels very hot. Stay hydrated.' })
  if (c.apparent_temperature <= 0) out.push({ level: 'warn', text: 'Freezing conditions. Dress warmly.' })
  if (Math.max(...hours.map(h => h.wind)) >= 40) out.push({ level: 'warn', text: 'Strong winds expected.' })
  return out.length ? out : [{ level: 'info', text: 'No alerts for the next 24 hours.' }]
}
export function buildWeather(d) {
  const c = d.current, h = d.hourly, dl = d.daily
  const key = c.time.slice(0, 13) + ':00'
  const idx = h.time.indexOf(key), start = idx >= 0 ? idx : 0
  const hours = []
  for (let i = start; i < Math.min(start + 24, h.time.length); i++)
    hours.push({ time: h.time[i], temp: h.temperature_2m[i], rain: h.precipitation_probability[i] ?? 0, wind: h.wind_speed_10m[i], uv: h.uv_index[i] ?? 0, cloud: h.cloud_cover[i] ?? 0, code: h.weather_code[i] })
  const daily = dl.time.map((t, i) => ({ date: t, code: dl.weather_code[i], max: dl.temperature_2m_max[i], min: dl.temperature_2m_min[i], rain: dl.precipitation_probability_max[i] ?? 0, sunrise: dl.sunrise[i].slice(11, 16), sunset: dl.sunset[i].slice(11, 16), uv: dl.uv_index_max[i] ?? 0 }))
  const current = { temp: c.temperature_2m, feels: c.apparent_temperature, humidity: c.relative_humidity_2m, wind: c.wind_speed_10m, precip: c.precipitation, code: c.weather_code, isDay: !!c.is_day, time: c.time }
  return { timezone: d.timezone, current, hourly: hours, daily, activities: plan(hours), alerts: makeAlerts(c, hours) }
}
const browserSearch = async q => {
  if (q.trim().length < 2) return []
  const d = await j(`${GEO}?name=${encodeURIComponent(q.trim())}&count=6&language=en`)
  return (d.results || []).map(r => ({ name: r.name, country: r.country || '', admin: r.admin1 || '', lat: r.latitude, lon: r.longitude }))
}
const browserWeather = async p => {
  const qs = new URLSearchParams({ latitude: p.lat, longitude: p.lon, timezone: 'auto', forecast_days: 7,
    current: 'temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,weather_code,wind_speed_10m',
    hourly: 'temperature_2m,precipitation_probability,wind_speed_10m,uv_index,cloud_cover,weather_code',
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset,uv_index_max' })
  try { return buildWeather(await j(`${FC}?${qs}`)) } catch (e) { if (e.message === 'Failed to fetch') throw e; throw new Error('Weather provider unavailable: ' + e.message) }
}
// localStorage helpers (wrapped: storage can be unavailable)
const load = k => { try { return JSON.parse(localStorage.getItem(k)) || [] } catch { return [] } }
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)) } catch { /* ignore */ } }

// ---------- Public API (same names in both modes) ----------
export const searchPlaces = q => (MODE === 'full' ? j(`${PY}/search?q=${encodeURIComponent(q)}`) : browserSearch(q))
export const weather = p => (MODE === 'full' ? j(`${PY}/weather?lat=${p.lat}&lon=${p.lon}`) : browserWeather(p))

export const favorites = async () => (MODE === 'full' ? j(`${JAVA}/favorites`) : load('sp.fav'))
export const addFavorite = async p => {
  if (MODE === 'full') return post(`${JAVA}/favorites`, body(p))
  const l = load('sp.fav'); if (!l.some(f => Math.abs(f.lat - p.lat) < 0.01 && Math.abs(f.lon - p.lon) < 0.01)) save('sp.fav', [{ ...body(p), id: Date.now() }, ...l])
}
export const deleteFavorite = async id => (MODE === 'full' ? j(`${JAVA}/favorites/${id}`, { method: 'DELETE' }) : save('sp.fav', load('sp.fav').filter(f => f.id !== id)))
export const history = async () => (MODE === 'full' ? j(`${JAVA}/history`) : load('sp.hist').slice(0, 8))
export const addHistory = async p => (MODE === 'full' ? post(`${JAVA}/history`, body(p)) : save('sp.hist', [{ ...body(p), id: Date.now() + Math.random() }, ...load('sp.hist')].slice(0, 200)))
export const clearHistory = async () => (MODE === 'full' ? j(`${JAVA}/history`, { method: 'DELETE' }) : save('sp.hist', []))
export const stats = async () => {
  if (MODE === 'full') return j(`${JAVA}/stats`)
  const m = new Map()
  for (const h of load('sp.hist')) { const k = h.name + '|' + h.country; m.set(k, (m.get(k) || 0) + 1) }
  return [...m].map(([k, count]) => { const [name, country] = k.split('|'); return { name, country, count } }).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)).slice(0, 5)
}
