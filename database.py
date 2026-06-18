import os
import sqlite3
import json
import hashlib

DB_FILE = os.path.join(os.path.dirname(__file__), "music_system.db")
SEED_FILE = os.path.join(os.path.dirname(__file__), "data", "seed_data.json")

def hash_password(password: str) -> str:
    """Hash a password using SHA-256 with a static salt for simple validation."""
    salt = "music_system_salt_12345"
    return hashlib.sha256((password + salt).encode('utf-8')).hexdigest()

def get_db_connection():
    """Create and return a database connection, configured for dictionary rows."""
    conn = sqlite3.connect(DB_FILE)
    conn.row_factory = sqlite3.Row
    # Enable foreign keys
    conn.execute("PRAGMA foreign_keys = ON;")
    return conn

def db_init():
    """Initialize the SQLite database, create tables, and seed songs."""
    conn = get_db_connection()
    cursor = conn.cursor()

    # Create Users Table
    cursor.execute("""
    CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT UNIQUE NOT NULL,
        password_hash TEXT NOT NULL,
        email TEXT,
        phone_number TEXT,
        google_id TEXT UNIQUE,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );
    """)

    # Create Songs Table
    cursor.execute("""
    CREATE TABLE IF NOT EXISTS songs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        artist TEXT NOT NULL,
        album TEXT,
        genre TEXT NOT NULL,
        release_year INTEGER,
        duration TEXT,
        danceability REAL,
        energy REAL,
        tempo REAL,
        audio_url TEXT,
        cover_url TEXT
    );
    """)

    # Create Ratings Table
    cursor.execute("""
    CREATE TABLE IF NOT EXISTS ratings (
        user_id INTEGER NOT NULL,
        song_id INTEGER NOT NULL,
        rating INTEGER CHECK(rating BETWEEN 1 AND 5),
        timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (user_id, song_id),
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        FOREIGN KEY (song_id) REFERENCES songs(id) ON DELETE CASCADE
    );
    """)

    # Create Playlists Table
    cursor.execute("""
    CREATE TABLE IF NOT EXISTS playlists (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        name TEXT NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
    """)

    # Create Playlist Songs Table
    cursor.execute("""
    CREATE TABLE IF NOT EXISTS playlist_songs (
        playlist_id INTEGER NOT NULL,
        song_id INTEGER NOT NULL,
        added_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (playlist_id, song_id),
        FOREIGN KEY (playlist_id) REFERENCES playlists(id) ON DELETE CASCADE,
        FOREIGN KEY (song_id) REFERENCES songs(id) ON DELETE CASCADE
    );
    """)

    conn.commit()

    # Run migration alters for existing databases
    try:
        cursor.execute("ALTER TABLE users ADD COLUMN email TEXT;")
    except sqlite3.OperationalError:
        pass
    try:
        cursor.execute("ALTER TABLE users ADD COLUMN phone_number TEXT;")
    except sqlite3.OperationalError:
        pass
    try:
        cursor.execute("ALTER TABLE users ADD COLUMN google_id TEXT;")
    except sqlite3.OperationalError:
        pass
    try:
        cursor.execute("CREATE UNIQUE INDEX IF NOT EXISTS idx_users_google_id ON users(google_id) WHERE google_id IS NOT NULL;")
    except sqlite3.OperationalError:
        pass

    try:
        cursor.execute("ALTER TABLE songs ADD COLUMN audio_url TEXT;")
    except sqlite3.OperationalError:
        pass

    try:
        cursor.execute("ALTER TABLE songs ADD COLUMN cover_url TEXT;")
    except sqlite3.OperationalError:
        pass

    conn.commit()

    # Seed songs if database is empty
    cursor.execute("SELECT COUNT(*) FROM songs;")
    count = cursor.fetchone()[0]
    if count == 0:
        print("Seeding database with tracks...")
        if os.path.exists(SEED_FILE):
            with open(SEED_FILE, 'r', encoding='utf-8') as f:
                songs = json.load(f)
                for song in songs:
                    cursor.execute("""
                    INSERT INTO songs (title, artist, album, genre, release_year, duration, danceability, energy, tempo, audio_url, cover_url)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);
                    """, (
                        song['title'],
                        song['artist'],
                        song.get('album', 'Single'),
                        song['genre'],
                        song.get('release_year', 2020),
                        song.get('duration', '3:00'),
                        song.get('danceability', 0.5),
                        song.get('energy', 0.5),
                        song.get('tempo', 120.0),
                        song.get('audio_url', ''),
                        song.get('cover_url', '')
                    ))
            conn.commit()
            print(f"Successfully seeded {len(songs)} songs.")
        else:
            print(f"Seed file not found at {SEED_FILE}")
    else:
        # Check if we need to update audio_urls and cover_urls in case they are missing/null
        cursor.execute("SELECT COUNT(*) FROM songs WHERE audio_url IS NULL OR audio_url = '' OR cover_url IS NULL OR cover_url = '';")
        empty_urls = cursor.fetchone()[0]
        if empty_urls > 0 and os.path.exists(SEED_FILE):
            print("Updating existing songs with audio and cover URLs...")
            with open(SEED_FILE, 'r', encoding='utf-8') as f:
                songs = json.load(f)
                for song in songs:
                    cursor.execute(
                        "UPDATE songs SET audio_url = ?, cover_url = ? WHERE title = ? AND artist = ?;",
                        (song.get('audio_url', ''), song.get('cover_url', ''), song['title'], song['artist'])
                    )
            conn.commit()

    # Dynamic check to import any newly added songs from seed_data.json
    if os.path.exists(SEED_FILE):
        print("Checking for new songs from seed_data.json to import...")
        with open(SEED_FILE, 'r', encoding='utf-8') as f:
            songs = json.load(f)
            new_inserts = 0
            for song in songs:
                cursor.execute("SELECT COUNT(*) FROM songs WHERE title = ? AND artist = ?;", (song['title'], song['artist']))
                exists = cursor.fetchone()[0]
                if exists == 0:
                    cursor.execute("""
                    INSERT INTO songs (title, artist, album, genre, release_year, duration, danceability, energy, tempo, audio_url, cover_url)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);
                    """, (
                        song['title'],
                        song['artist'],
                        song.get('album', 'Single'),
                        song['genre'],
                        song.get('release_year', 2020),
                        song.get('duration', '3:00'),
                        song.get('danceability', 0.5),
                        song.get('energy', 0.5),
                        song.get('tempo', 120.0),
                        song.get('audio_url', ''),
                        song.get('cover_url', '')
                    ))
                    new_inserts += 1
            if new_inserts > 0:
                conn.commit()
                print(f"Dynamically injected {new_inserts} new tracks into the database.")

    conn.close()

# Helper query execution functions
def fetch_all(query: str, params: tuple = ()) -> list:
    """Execute query and return list of dictionaries."""
    conn = get_db_connection()
    try:
        cursor = conn.cursor()
        cursor.execute(query, params)
        rows = cursor.fetchall()
        return [dict(row) for row in rows]
    finally:
        conn.close()

def fetch_one(query: str, params: tuple = ()) -> dict:
    """Execute query and return single row as dictionary, or None."""
    conn = get_db_connection()
    try:
        cursor = conn.cursor()
        cursor.execute(query, params)
        row = cursor.fetchone()
        return dict(row) if row else None
    finally:
        conn.close()

def execute_write(query: str, params: tuple = ()) -> int:
    """Execute insert/update/delete query and return lastrowid."""
    conn = get_db_connection()
    try:
        cursor = conn.cursor()
        cursor.execute(query, params)
        conn.commit()
        return cursor.lastrowid
    finally:
        conn.close()

# User APIs
def create_user(username: str, password_plain: str, email: str = None, phone_number: str = None) -> int:
    """Create a new user with hashed password, email, and phone number."""
    pw_hash = hash_password(password_plain)
    return execute_write(
        "INSERT INTO users (username, password_hash, email, phone_number) VALUES (?, ?, ?, ?);",
        (username.strip(), pw_hash, email, phone_number)
    )

def get_user_by_username(username: str) -> dict:
    """Retrieve user dictionary by username."""
    return fetch_one(
        "SELECT id, username, email, phone_number, password_hash, google_id, created_at FROM users WHERE username = ?;",
        (username.strip(),)
    )

def get_user_by_id(user_id: int) -> dict:
    """Retrieve user dictionary by ID."""
    return fetch_one(
        "SELECT id, username, email, phone_number, google_id, created_at FROM users WHERE id = ?;",
        (user_id,)
    )

def find_or_create_google_user(google_id: str, username: str, email: str) -> dict:
    """Find user by google_id, or create a new user with google_id."""
    user = fetch_one("SELECT id, username, email, phone_number, google_id FROM users WHERE google_id = ?;", (google_id,))
    if user:
        return dict(user)
    
    # If username is already taken, append a suffix to ensure uniqueness
    base_username = username.strip()
    final_username = base_username
    counter = 1
    while True:
        existing = get_user_by_username(final_username)
        if not existing:
            break
        final_username = f"{base_username}_{counter}"
        counter += 1
        
    pw_hash = hash_password("google_oauth_dummy_password_" + google_id)
    user_id = execute_write(
        "INSERT INTO users (username, password_hash, email, google_id) VALUES (?, ?, ?, ?);",
        (final_username, pw_hash, email, google_id)
    )
    return {"id": user_id, "username": final_username, "email": email, "phone_number": None, "google_id": google_id}

# Songs APIs
def get_songs(search_query: str = None, genre: str = None, user_id: int = None, limit: int = 20, offset: int = 0) -> dict:
    """Retrieve songs list, including user ratings if user_id is provided, along with total count."""
    params = []
    where_clauses = []

    if search_query:
        where_clauses.append("(s.title LIKE ? OR s.artist LIKE ? OR s.album LIKE ?)")
        search_param = f"%{search_query}%"
        params.extend([search_param, search_param, search_param])
    
    if genre:
        where_clauses.append("s.genre = ?")
        params.append(genre)

    where_str = ""
    if where_clauses:
        where_str = "WHERE " + " AND ".join(where_clauses)

    # Base count query
    count_query = f"SELECT COUNT(*) as total FROM songs s {where_str};"
    total_count = fetch_one(count_query, tuple(params))['total']

    # Select query
    if user_id:
        select_query = f"""
        SELECT 
            s.*, 
            r.rating as user_rating,
            (SELECT AVG(rating) FROM ratings WHERE song_id = s.id) as avg_rating,
            (SELECT COUNT(*) FROM ratings WHERE song_id = s.id) as total_ratings
        FROM songs s
        LEFT JOIN ratings r ON s.id = r.song_id AND r.user_id = ?
        {where_str}
        ORDER BY s.title ASC
        LIMIT ? OFFSET ?;
        """
        select_params = [user_id] + params + [limit, offset]
    else:
        select_query = f"""
        SELECT 
            s.*,
            (SELECT AVG(rating) FROM ratings WHERE song_id = s.id) as avg_rating,
            (SELECT COUNT(*) FROM ratings WHERE song_id = s.id) as total_ratings
        FROM songs s
        {where_str}
        ORDER BY s.title ASC
        LIMIT ? OFFSET ?;
        """
        select_params = params + [limit, offset]

    songs_list = fetch_all(select_query, tuple(select_params))
    return {"songs": songs_list, "total": total_count}

def get_genres() -> list:
    """Get unique list of genres sorted alphabetically."""
    rows = fetch_all("SELECT DISTINCT genre FROM songs ORDER BY genre ASC;")
    return [row['genre'] for row in rows]

def import_external_song(title: str, artist: str, album: str, genre: str, release_year: int, duration: str, audio_url: str, cover_url: str = None) -> int:
    """Import a song search result from iTunes/external API into the local catalog."""
    existing = fetch_one("SELECT id FROM songs WHERE title = ? AND artist = ?;", (title.strip(), artist.strip()))
    if existing:
        return existing['id']
    
    return execute_write("""
    INSERT INTO songs (title, artist, album, genre, release_year, duration, danceability, energy, tempo, audio_url, cover_url)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);
    """, (
        title.strip(),
        artist.strip(),
        album.strip() if album else "Single",
        genre.strip() if genre else "Pop",
        release_year or 2024,
        duration or "3:00",
        0.6,
        0.6,
        120.0,
        audio_url,
        cover_url
    ))

# Ratings APIs
def add_rating(user_id: int, song_id: int, rating: int):
    """Upsert rating for user and song."""
    # SQLite INSERT OR REPLACE
    execute_write("""
    INSERT INTO ratings (user_id, song_id, rating)
    VALUES (?, ?, ?)
    ON CONFLICT(user_id, song_id) DO UPDATE SET rating = excluded.rating, timestamp = CURRENT_TIMESTAMP;
    """, (user_id, song_id, rating))

def get_user_ratings(user_id: int) -> list:
    """Get list of songs rated by the user with their rating values."""
    query = """
    SELECT r.rating, r.timestamp, s.* 
    FROM ratings r
    JOIN songs s ON r.song_id = s.id
    WHERE r.user_id = ?
    ORDER BY r.timestamp DESC;
    """
    return fetch_all(query, (user_id,))

# Playlists APIs
def create_playlist(user_id: int, name: str) -> int:
    """Create a new playlist for the user."""
    return execute_write(
        "INSERT INTO playlists (user_id, name) VALUES (?, ?);",
        (user_id, name.strip())
    )

def delete_playlist(playlist_id: int, user_id: int):
    """Delete a playlist owned by the user."""
    execute_write("DELETE FROM playlists WHERE id = ? AND user_id = ?;", (playlist_id, user_id))

def get_playlists(user_id: int) -> list:
    """Get list of playlists for user, including song count."""
    query = """
    SELECT p.*, COUNT(ps.song_id) as song_count
    FROM playlists p
    LEFT JOIN playlist_songs ps ON p.id = ps.playlist_id
    WHERE p.user_id = ?
    GROUP BY p.id
    ORDER BY p.created_at DESC;
    """
    return fetch_all(query, (user_id,))

def get_playlist_songs(playlist_id: int, user_id: int) -> list:
    """Get songs in a specific playlist if it belongs to the user."""
    # Check playlist ownership first
    playlist = fetch_one("SELECT id FROM playlists WHERE id = ? AND user_id = ?;", (playlist_id, user_id))
    if not playlist:
        return []

    query = """
    SELECT s.*, ps.added_at, r.rating as user_rating
    FROM playlist_songs ps
    JOIN songs s ON ps.song_id = s.id
    LEFT JOIN ratings r ON s.id = r.song_id AND r.user_id = ?
    WHERE ps.playlist_id = ?
    ORDER BY ps.added_at ASC;
    """
    return fetch_all(query, (user_id, playlist_id))

def add_song_to_playlist(playlist_id: int, song_id: int, user_id: int):
    """Add a song to a playlist, verifying ownership."""
    # Check ownership
    playlist = fetch_one("SELECT id FROM playlists WHERE id = ? AND user_id = ?;", (playlist_id, user_id))
    if not playlist:
        raise PermissionError("Playlist not found or access denied")
    
    execute_write("""
    INSERT OR IGNORE INTO playlist_songs (playlist_id, song_id)
    VALUES (?, ?);
    """, (playlist_id, song_id))

def remove_song_from_playlist(playlist_id: int, song_id: int, user_id: int):
    """Remove a song from a playlist, verifying ownership."""
    # Check ownership
    playlist = fetch_one("SELECT id FROM playlists WHERE id = ? AND user_id = ?;", (playlist_id, user_id))
    if not playlist:
        raise PermissionError("Playlist not found or access denied")
    
    execute_write("""
    DELETE FROM playlist_songs WHERE playlist_id = ? AND song_id = ?;
    """, (playlist_id, song_id))

# System-wide Popularity API (Popularity Recommender & Fallback)
def get_popular_songs(limit: int = 10) -> list:
    """Retrieve tracks ordered by weighted rating count and average score."""
    query = """
    SELECT 
        s.*, 
        AVG(r.rating) as avg_rating,
        COUNT(r.rating) as rating_count,
        -- Weighted rating: (v/(v+m)) * R + (m/(v+m)) * C
        -- v: rating count, m: min ratings to be listed (say 1), R: avg rating, C: global avg rating
        (COUNT(r.rating) * AVG(r.rating) + 1 * 3.5) / (COUNT(r.rating) + 1) as score
    FROM songs s
    LEFT JOIN ratings r ON s.id = r.song_id
    GROUP BY s.id
    ORDER BY score DESC, rating_count DESC
    LIMIT ?;
    """
    return fetch_all(query, (limit,))

# Analytics APIs
def get_genre_distribution(user_id: int) -> list:
    """Get the distribution of genres based on the user's high-rated songs (>=3) or play counts (simulation)."""
    query = """
    SELECT s.genre, COUNT(r.song_id) as count, AVG(r.rating) as avg_rating
    FROM ratings r
    JOIN songs s ON r.song_id = s.id
    WHERE r.user_id = ?
    GROUP BY s.genre
    ORDER BY count DESC;
    """
    return fetch_all(query, (user_id,))

def get_audio_feature_averages(user_id: int) -> dict:
    """Get the average danceability, energy, and tempo for songs rated 4 or 5 stars by the user."""
    query = """
    SELECT 
        AVG(s.danceability) as avg_danceability,
        AVG(s.energy) as avg_energy,
        AVG(s.tempo) as avg_tempo,
        COUNT(s.id) as rated_count
    FROM ratings r
    JOIN songs s ON r.song_id = s.id
    WHERE r.user_id = ? AND r.rating >= 4;
    """
    row = fetch_one(query, (user_id,))
    if row and row['rated_count'] > 0:
        return {
            "danceability": row['avg_danceability'],
            "energy": row['avg_energy'],
            "tempo": row['avg_tempo'],
            "count": row['rated_count']
        }
    return None

def get_all_songs() -> list:
    """Fetch all songs in database."""
    return fetch_all("SELECT * FROM songs;")

def get_all_ratings() -> list:
    """Fetch all user ratings (for collaborative filtering)."""
    return fetch_all("SELECT user_id, song_id, rating FROM ratings;")
