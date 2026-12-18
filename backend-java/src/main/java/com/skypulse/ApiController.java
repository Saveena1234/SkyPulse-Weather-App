package com.skypulse;

import java.util.List;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

/** REST API for favourites, search history and statistics, stored in an H2 SQL database. */
@RestController
@RequestMapping("/api")
@CrossOrigin(origins = {"http://localhost:5173", "http://127.0.0.1:5173"})
public class ApiController {
    public record Place(Long id, String name, String country, double lat, double lon) {}
    public record Stat(String name, String country, int count) {}

    private static final RowMapper<Place> PLACE = (rs, i) -> new Place(rs.getLong("id"),
            rs.getString("place_name"), rs.getString("country"), rs.getDouble("lat"), rs.getDouble("lon"));
    private static final String COLS = "SELECT id, place_name, country, lat, lon FROM ";

    private final JdbcTemplate db;
    public ApiController(JdbcTemplate db) { this.db = db; }

    private static Place valid(Place p) {
        if (p == null || p.name() == null || p.name().isBlank() || p.name().length() > 120
                || p.lat() < -90 || p.lat() > 90 || p.lon() < -180 || p.lon() > 180)
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid place");
        return p;
    }

    @GetMapping("/favorites")
    public List<Place> favorites() { return db.query(COLS + "favorites ORDER BY id DESC", PLACE); }

    @PostMapping("/favorites") @ResponseStatus(HttpStatus.CREATED)
    public Map<String, Object> addFavorite(@RequestBody Place p) {
        valid(p);
        Integer n = db.queryForObject("SELECT COUNT(*) FROM favorites WHERE ABS(lat - ?) < 0.01 AND ABS(lon - ?) < 0.01",
                Integer.class, p.lat(), p.lon());
        if (n != null && n > 0) return Map.of("ok", true, "duplicate", true);
        db.update("INSERT INTO favorites(place_name, country, lat, lon) VALUES (?,?,?,?)", p.name(), p.country(), p.lat(), p.lon());
        return Map.of("ok", true, "duplicate", false);
    }

    @DeleteMapping("/favorites/{id}") @ResponseStatus(HttpStatus.NO_CONTENT)
    public void deleteFavorite(@PathVariable long id) { db.update("DELETE FROM favorites WHERE id = ?", id); }

    @GetMapping("/history")
    public List<Place> history() { return db.query(COLS + "history ORDER BY id DESC LIMIT 8", PLACE); }

    @PostMapping("/history") @ResponseStatus(HttpStatus.CREATED)
    public Map<String, Object> addHistory(@RequestBody Place p) {
        valid(p);
        db.update("INSERT INTO history(place_name, country, lat, lon) VALUES (?,?,?,?)", p.name(), p.country(), p.lat(), p.lon());
        return Map.of("ok", true);
    }

    @DeleteMapping("/history") @ResponseStatus(HttpStatus.NO_CONTENT)
    public void clearHistory() { db.update("DELETE FROM history"); }

    /** SQL aggregate: the 5 most searched places. */
    @GetMapping("/stats")
    public List<Stat> stats() {
        return db.query("SELECT place_name, country, COUNT(*) AS cnt FROM history GROUP BY place_name, country ORDER BY cnt DESC, place_name LIMIT 5",
                (rs, i) -> new Stat(rs.getString("place_name"), rs.getString("country"), rs.getInt("cnt")));
    }
}
