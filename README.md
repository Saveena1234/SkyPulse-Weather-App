# SkyPulse – Weather Forecast & Activity Planner
React (HTML/CSS) + Python (FastAPI) + Java (Spring Boot) + SQL (H2).
Run all three services (three terminals):
```
cd backend-python && python -m venv venv && venv\Scripts\activate && pip install -r requirements.txt && uvicorn main:app --reload --port 8000
cd backend-java && mvn spring-boot:run
cd frontend && npm install && npm run dev      # http://localhost:5173
```
SQL console: http://localhost:8080/h2-console  (JDBC URL: jdbc:h2:file:./data/skypulse, user: sa, no password)
Weather data: Open-Meteo (free, no API key).
