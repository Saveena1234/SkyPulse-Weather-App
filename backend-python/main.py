"""SkyPulse insight service (Python + FastAPI).
Fetches forecast data from Open-Meteo (free, no API key) and adds:
  * an activity score (0-100) and best hour for 4 activities
  * simple weather alerts (estimates from forecast data, NOT official warnings)
"""
from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
import requests

app = FastAPI(title="SkyPulse Insight Service")
app.add_middleware(CORSMiddleware, allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
                   allow_methods=["*"], allow_headers=["*"])

GEO = "https://geocoding-api.open-meteo.com/v1/search"
FORECAST = "https://api.open-meteo.com/v1/forecast"

# ideal = best temperature (C), tol = how far from ideal before big penalty, wind = km/h comfort limit
ACTIVITIES = {
    "Running": {"icon": "🏃", "ideal": 12, "tol": 10, "wind": 25},
    "Cycling": {"icon": "🚴", "ideal": 18, "tol": 10, "wind": 20},
    "Picnic": {"icon": "🧺", "ideal": 24, "tol": 8, "wind": 18},
    "Stargazing": {"icon": "🔭", "ideal": 15, "tol": 15, "wind": 30, "night": True},
}


def get_json(url, params):
    try:
        r = requests.get(url, params=params, timeout=10)
        r.raise_for_status()
        return r.json()
    except requests.RequestException as e:
        raise HTTPException(status_code=502, detail=f"Weather provider unavailable: {e}")


def score(a, h):
    """Start at 100 and subtract penalties. Clamped to 0-100."""
    s = 100.0
    s -= min(50.0, abs(h["temp"] - a["ideal"]) / a["tol"] * 25)  # temperature comfort
    s -= h["rain"] * 0.5                                          # rain probability (%)
    s -= max(0.0, h["wind"] - a["wind"]) * 1.5                    # wind over comfort limit
    if a.get("night"):
        s -= h["cloud"] * 0.6                                     # clouds hide stars
    else:
        s -= max(0.0, h["uv"] - 6) * 5                            # strong UV
    return max(0, min(100, round(s)))


def plan(hours):
    out = []
    for name, a in ACTIVITIES.items():
        best = None
        for h in hours:
            hr = int(h["time"][11:13])
            allowed = (hr >= 21 or hr <= 4) if a.get("night") else 6 <= hr <= 21
            if not allowed:
                continue
            s = score(a, h)
            if best is None or s > best[0]:
                best = (s, h)
        if best is None:
            continue
        s, h = best
        why = []
        if h["rain"] >= 40: why.append(f"{h['rain']}% chance of rain")
        if h["wind"] > a["wind"]: why.append("windy")
        if h["uv"] >= 8 and not a.get("night"): why.append("high UV")
        if abs(h["temp"] - a["ideal"]) > a["tol"]: why.append("temperature far from ideal")
        if a.get("night") and h["cloud"] >= 50: why.append("cloudy sky")
        out.append({"name": name, "icon": a["icon"], "score": s,
                    "label": "Great" if s >= 75 else "Okay" if s >= 50 else "Poor",
                    "bestTime": h["time"][11:16],
                    "reason": ", ".join(why) or "Conditions look comfortable"})
    return out


def make_alerts(c, hours):
    out = []
    if any(h["rain"] >= 60 for h in hours[:6]): out.append({"level": "warn", "text": "Rain likely within the next 6 hours."})
    if max(h["uv"] for h in hours) >= 8: out.append({"level": "warn", "text": "High UV expected today. Use sun protection."})
    if c["apparent_temperature"] >= 35: out.append({"level": "warn", "text": "It feels very hot. Stay hydrated."})
    if c["apparent_temperature"] <= 0: out.append({"level": "warn", "text": "Freezing conditions. Dress warmly."})
    if max(h["wind"] for h in hours) >= 40: out.append({"level": "warn", "text": "Strong winds expected."})
    return out or [{"level": "info", "text": "No alerts for the next 24 hours."}]


@app.get("/search")
def search(q: str = Query("", max_length=80)):
    if len(q.strip()) < 2:
        return []
    data = get_json(GEO, {"name": q.strip(), "count": 6, "language": "en"})
    return [{"name": r["name"], "country": r.get("country", ""), "admin": r.get("admin1", ""),
             "lat": r["latitude"], "lon": r["longitude"]} for r in (data.get("results") or [])]


@app.get("/weather")
def weather(lat: float = Query(..., ge=-90, le=90), lon: float = Query(..., ge=-180, le=180)):
    d = get_json(FORECAST, {
        "latitude": lat, "longitude": lon, "timezone": "auto", "forecast_days": 7,
        "current": "temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,weather_code,wind_speed_10m",
        "hourly": "temperature_2m,precipitation_probability,wind_speed_10m,uv_index,cloud_cover,weather_code",
        "daily": "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset,uv_index_max"})
    try:
        c, h, dl = d["current"], d["hourly"], d["daily"]
        key = c["time"][:13] + ":00"
        start = h["time"].index(key) if key in h["time"] else 0
        hours = [{"time": h["time"][i], "temp": h["temperature_2m"][i], "rain": h["precipitation_probability"][i] or 0,
                  "wind": h["wind_speed_10m"][i], "uv": h["uv_index"][i] or 0, "cloud": h["cloud_cover"][i] or 0,
                  "code": h["weather_code"][i]} for i in range(start, min(start + 24, len(h["time"])))]
        days = [{"date": dl["time"][i], "code": dl["weather_code"][i], "max": dl["temperature_2m_max"][i],
                 "min": dl["temperature_2m_min"][i], "rain": dl["precipitation_probability_max"][i] or 0,
                 "sunrise": dl["sunrise"][i][11:16], "sunset": dl["sunset"][i][11:16], "uv": dl["uv_index_max"][i] or 0}
                for i in range(len(dl["time"]))]
        current = {"temp": c["temperature_2m"], "feels": c["apparent_temperature"], "humidity": c["relative_humidity_2m"],
                   "wind": c["wind_speed_10m"], "precip": c["precipitation"], "code": c["weather_code"],
                   "isDay": bool(c["is_day"]), "time": c["time"]}
        return {"timezone": d.get("timezone"), "current": current, "hourly": hours, "daily": days,
                "activities": plan(hours), "alerts": make_alerts(c, hours)}
    except (KeyError, TypeError, ValueError, IndexError):
        raise HTTPException(status_code=502, detail="Unexpected response from weather provider")
