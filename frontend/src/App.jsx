import { useEffect, useState } from 'react'
import * as api from './api'
import { wmo } from './wmo'

const DEFAULT = { name: 'Hyderabad', country: 'India', lat: 17.385, lon: 78.4867 }
const QUICK = [DEFAULT, { name: 'London', country: 'United Kingdom', lat: 51.5072, lon: -0.1276 },
  { name: 'New York', country: 'United States', lat: 40.7128, lon: -74.006 }, { name: 'Tokyo', country: 'Japan', lat: 35.6762, lon: 139.6503 }]
const dayName = (d, i) => (i === 0 ? 'Today' : new Date(d + 'T12:00').toLocaleDateString(undefined, { weekday: 'short' }))

function HourlyChart({ hours, T, unit }) {
  const W = 720, H = 190, px = 28, top = 28, ph = 100, n = hours.length
  const ts = hours.map(h => T(h.temp)); const lo = Math.min(...ts), hi = Math.max(...ts), span = hi - lo || 1
  const x = i => px + (i * (W - 2 * px)) / Math.max(1, n - 1), y = t => top + ((hi - t) / span) * ph
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="chart" role="img" aria-label={`Next 24 hours: temperature from ${Math.round(lo)} to ${Math.round(hi)} degrees ${unit}, with hourly rain chances as bars`}>
      {hours.map((h, i) => <rect key={i} x={x(i) - 5} y={H - 22 - h.rain * 0.4} width="10" height={h.rain * 0.4} className="rain" />)}
      <polyline points={ts.map((t, i) => `${x(i)},${y(t)}`).join(' ')} className="line" fill="none" />
      {hours.map((h, i) => i % 3 === 0 && (
        <g key={i}><circle cx={x(i)} cy={y(ts[i])} r="3.5" className="dot" />
          <text x={x(i)} y={y(ts[i]) - 9} textAnchor="middle" className="tl">{Math.round(ts[i])}°</text>
          <text x={x(i)} y={H - 6} textAnchor="middle" className="tl dim">{h.time.slice(11, 16)}</text></g>))}
    </svg>
  )
}

export default function App() {
  const [unit, setUnit] = useState('C'); const [q, setQ] = useState(''); const [sug, setSug] = useState([])
  const [place, setPlace] = useState(null); const [data, setData] = useState(null); const [busy, setBusy] = useState(false); const [err, setErr] = useState('')
  const [favs, setFavs] = useState([]); const [hist, setHist] = useState([]); const [stats, setStats] = useState([]); const [javaOk, setJavaOk] = useState(true)

  const T = c => (unit === 'C' ? c : (c * 9) / 5 + 32)
  const deg = c => `${Math.round(T(c))}°`
  const wind = k => (unit === 'C' ? `${Math.round(k)} km/h` : `${Math.round(k * 0.621371)} mph`)

  const loadLists = async () => {
    try { const [a, b, c] = await Promise.all([api.favorites(), api.history(), api.stats()]); setFavs(a); setHist(b); setStats(c); setJavaOk(true) }
    catch { setJavaOk(false) }
  }
  const pick = async (p, record = true) => {
    setBusy(true); setErr(''); setSug([]); setQ(''); setPlace(p)
    try {
      setData(await api.weather(p))
      if (record) api.addHistory(p).then(loadLists).catch(() => setJavaOk(false))
    } catch (e) { setErr(e.message === 'Failed to fetch' ? (api.MODE === 'full' ? 'Cannot reach the Python weather service (port 8000). Is it running?' : 'Cannot reach the weather provider. Check your internet connection.') : e.message); setData(null) }
    finally { setBusy(false) }
  }
  useEffect(() => { loadLists(); pick(DEFAULT, false) }, [])
  useEffect(() => {
    if (q.trim().length < 2) { setSug([]); return }
    const t = setTimeout(async () => { try { setSug(await api.searchPlaces(q)) } catch { setSug([]) } }, 300)
    return () => clearTimeout(t)
  }, [q])

  const locate = () => {
    if (!navigator.geolocation) return setErr('Geolocation is not supported in this browser')
    navigator.geolocation.getCurrentPosition(
      pos => pick({ name: 'My location', country: '', lat: +pos.coords.latitude.toFixed(4), lon: +pos.coords.longitude.toFixed(4) }, false),
      () => setErr('Location permission was denied'))
  }
  const fav = place && favs.find(f => Math.abs(f.lat - place.lat) < 0.01 && Math.abs(f.lon - place.lon) < 0.01)
  const toggleFav = async () => {
    try { if (fav) await api.deleteFavorite(fav.id); else await api.addFavorite(place); loadLists() } catch { setJavaOk(false) }
  }

  const cur = data?.current; const [label, emoji, theme] = cur ? wmo(cur.code) : ['', '', 'cloud']
  const skin = cur && !cur.isDay && (theme === 'clear' || theme === 'cloud') ? 'night' : theme
  const goto = p => pick({ name: p.name, country: p.country, lat: p.lat, lon: p.lon })
  const List = ({ items, empty }) => items.length
    ? <ul className="plist">{items.map(p => <li key={p.id}><button onClick={() => goto(p)}>{p.name}<small>{p.country}</small></button></li>)}</ul>
    : <p className="dim">{empty}</p>

  return (
    <div className="app" data-theme={skin}>
      <header>
        <h1>Sky<span>Pulse</span></h1>
        <div className="search">
          <input type="search" aria-label="Search city" placeholder="Search a city…" value={q} onChange={e => setQ(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter' && sug[0]) goto(sug[0]); if (e.key === 'Escape') { setQ(''); setSug([]) } }} />
          {sug.length > 0 && <ul className="sug" role="listbox">{sug.map(s => <li key={`${s.lat}${s.lon}`}><button role="option" aria-selected="false" onClick={() => goto(s)}>{s.name}<small>{[s.admin, s.country].filter(Boolean).join(', ')}</small></button></li>)}</ul>}
        </div>
        <button className="btn" onClick={locate}>📍 My location</button>
        <button className="btn" aria-label={`Switch to ${unit === 'C' ? 'Fahrenheit' : 'Celsius'}`} onClick={() => setUnit(unit === 'C' ? 'F' : 'C')}>°{unit}</button>
      </header>

      <div className="layout">
        <aside>
          <section><h2>★ Favourites</h2><List items={favs} empty="Tap ☆ on a city to save it." /></section>
          <section><h2>🕘 Recent searches</h2><List items={hist} empty="No searches yet." />
            {hist.length > 0 && <button className="btn small" onClick={() => api.clearHistory().then(loadLists)}>Clear history</button>}</section>
          <section><h2>🔥 Most searched</h2>
            {stats.length ? <ol className="stats">{stats.map(s => <li key={s.name + s.country}>{s.name} <b>×{s.count}</b></li>)}</ol> : <p className="dim">Appears after you search.</p>}</section>
          {!javaOk && <p className="notice" role="status">⚠ Java service offline (port 8080). Weather works, but favourites and history are unavailable.</p>}
        </aside>

        <main>
          {err && <div className="error" role="alert"><b>Error:</b> {err}</div>}
          {!place && <p>Search for a city or use your location.</p>}
          {busy && <p role="status" className="dim">Loading forecast…</p>}
          {!data && !busy && <div className="quick">{QUICK.map(p => <button key={p.name} className="btn" onClick={() => goto(p)}>{p.name}</button>)}</div>}
          {data && place && <>
            <section className="hero">
              <div>
                <div className="place">{place.name}{place.country && <small>, {place.country}</small>}
                  {javaOk && <button className="star" aria-label={fav ? 'Remove from favourites' : 'Add to favourites'} aria-pressed={!!fav} onClick={toggleFav}>{fav ? '★' : '☆'}</button>}</div>
                <div className="temp">{deg(cur.temp)}<span>{emoji} {label}</span></div>
                <div className="dim">Feels like {deg(cur.feels)} · Local time {cur.time.slice(11, 16)}</div>
              </div>
              <dl className="facts">
                <div><dt>Humidity</dt><dd>{cur.humidity}%</dd></div><div><dt>Wind</dt><dd>{wind(cur.wind)}</dd></div>
                <div><dt>Rain now</dt><dd>{cur.precip} mm</dd></div><div><dt>UV today</dt><dd>{data.daily[0].uv}</dd></div>
                <div><dt>Sunrise</dt><dd>{data.daily[0].sunrise}</dd></div><div><dt>Sunset</dt><dd>{data.daily[0].sunset}</dd></div>
              </dl>
            </section>

            <section className="panel" aria-label="Alerts">{data.alerts.map((a, i) => <div key={i} className={'alert ' + a.level}>{a.level === 'warn' ? '⚠ Heads up: ' : 'ℹ '}{a.text}</div>)}</section>

            <section className="panel"><h2>Next 24 hours</h2><HourlyChart hours={data.hourly} T={T} unit={unit} /><p className="dim">Line = temperature (°{unit}) · bars = chance of rain</p></section>

            <section className="panel"><h2>Activity planner</h2>
              <div className="acts">{data.activities.map(a => (
                <div className="act" key={a.name}>
                  <div className="ring" style={{ '--p': a.score }} role="img" aria-label={`${a.name} score ${a.score} out of 100, ${a.label}`}><span>{a.score}</span></div>
                  <div><b>{a.icon} {a.name}</b><div>{a.label} · best at {a.bestTime}</div><small className="dim">{a.reason}</small></div>
                </div>))}</div>
              <p className="dim">Estimates from forecast temperature, rain chance, wind, UV and cloud cover. Not official advice.</p></section>

            <section className="panel"><h2>7-day forecast</h2>
              <ul className="days">{data.daily.map((d, i) => { const [l, e] = wmo(d.code); return (
                <li key={d.date}><span className="dn">{dayName(d.date, i)}</span><span title={l} aria-label={l}>{e}</span><span className="dim">💧{d.rain}%</span><span>{deg(d.min)} / <b>{deg(d.max)}</b></span></li>) })}</ul></section>
          </>}
          <footer className="dim">Data: Open-Meteo. Alerts are estimates from forecast data, not official warnings.{api.MODE === 'browser' && ' Online demo mode: favourites and history are saved in this browser only.'}</footer>
        </main>
      </div>
    </div>
  )
}
