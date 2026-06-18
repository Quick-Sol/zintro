import os
import urllib.request
import urllib.parse
import json
from fastapi import FastAPI, HTTPException, Header, Response, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse
from pydantic import BaseModel
import database
import recommender

app = FastAPI(
    title="Music Recommendation System API",
    description="Backend API for personalized music recommendations, playlist management, and analytics.",
    version="1.0.0"
)

# Enable CORS for local testing if needed
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Initialize DB on Startup
@app.on_event("startup")
def startup_event():
    print("Starting up...")
    database.db_init()
    print("Database check completed!")

# --- Models ---
class UserRegister(BaseModel):
    username: str
    password: str
    email: str
    phone_number: str

class UserLogin(BaseModel):
    username: str
    password: str

class GoogleAuthRequest(BaseModel):
    google_id: str
    username: str
    email: str

class RatingSubmission(BaseModel):
    user_id: int
    song_id: int
    rating: int

class PlaylistCreate(BaseModel):
    user_id: int
    name: str

class PlaylistSongAdd(BaseModel):
    user_id: int
    song_id: int

class SongImportRequest(BaseModel):
    title: str
    artist: str
    album: str
    genre: str
    release_year: int
    duration: str
    audio_url: str
    cover_url: str = None

# --- API Endpoints ---

# Authentication
@app.post("/api/auth/register", status_code=status.HTTP_201_CREATED)
def register(user: UserRegister):
    if not user.username or not user.password or not user.email or not user.phone_number:
        raise HTTPException(status_code=400, detail="Username, password, email, and phone number are required")
    
    # Check if user already exists
    existing = database.get_user_by_username(user.username)
    if existing:
        raise HTTPException(status_code=400, detail="Username is already taken")
    
    try:
        user_id = database.create_user(user.username, user.password, user.email, user.phone_number)
        return {"id": user_id, "username": user.username, "message": "Registration successful!"}
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to create user: {str(e)}")

@app.post("/api/auth/login")
def login(user: UserLogin):
    if not user.username or not user.password:
        raise HTTPException(status_code=400, detail="Username and password are required")
        
    user_db = database.get_user_by_username(user.username)
    if not user_db:
        raise HTTPException(status_code=401, detail="Invalid username or password")
        
    # Check if they are a google-only user trying to log in with blank pass
    if user_db["google_id"] and not user_db["password_hash"]:
         raise HTTPException(status_code=401, detail="This account is registered with Google. Please use Google Login.")
         
    hashed_input = database.hash_password(user.password)
    if user_db["password_hash"] != hashed_input:
        raise HTTPException(status_code=401, detail="Invalid username or password")
        
    return {
        "id": user_db["id"],
        "username": user_db["username"],
        "message": "Login successful!"
    }

@app.post("/api/auth/google")
def google_auth(req: GoogleAuthRequest):
    if not req.google_id or not req.username or not req.email:
        raise HTTPException(status_code=400, detail="Google authentication details are incomplete")
    try:
        user = database.find_or_create_google_user(req.google_id, req.username, req.email)
        return {
            "id": user["id"],
            "username": user["username"],
            "email": user["email"],
            "message": "Google authentication successful!"
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to process Google authentication: {str(e)}")

# Songs
@app.get("/api/songs")
def list_songs(
    search: str = None, 
    genre: str = None, 
    user_id: int = None, 
    limit: int = 12, 
    offset: int = 0
):
    try:
        return database.get_songs(search_query=search, genre=genre, user_id=user_id, limit=limit, offset=offset)
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Database query failed: {str(e)}")

@app.get("/api/songs/genres")
def list_genres():
    return {"genres": database.get_genres()}

@app.post("/api/songs/rate")
def rate_song(sub: RatingSubmission):
    if sub.rating < 1 or sub.rating > 5:
        raise HTTPException(status_code=400, detail="Rating must be between 1 and 5")
    
    # Check if song exists
    # Simple verification by checking count or executing
    try:
        database.add_rating(sub.user_id, sub.song_id, sub.rating)
        return {"message": "Rating updated successfully!"}
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to submit rating: {str(e)}")

@app.get("/api/external/search")
def search_external_music(q: str = ""):
    if not q.strip():
        return {"tracks": []}
    try:
        encoded_query = urllib.parse.quote(q.strip())
        url = f"https://itunes.apple.com/search?term={encoded_query}&media=music&limit=20"
        req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0'})
        with urllib.request.urlopen(req, timeout=8) as response:
            res_data = json.loads(response.read().decode('utf-8'))
            results = res_data.get("results", [])
            tracks = []
            for item in results:
                duration_ms = item.get("trackTimeMillis", 180000)
                tot_sec = duration_ms // 1000
                minutes = tot_sec // 60
                seconds = tot_sec % 60
                duration_str = f"{minutes}:{seconds:02d}"
                
                tracks.append({
                    "id": f"ext_{item.get('trackId')}",
                    "title": item.get("trackName", "Unknown Track"),
                    "artist": item.get("artistName", "Unknown Artist"),
                    "album": item.get("collectionName", "Single"),
                    "genre": item.get("primaryGenreName", "Pop"),
                    "release_year": int(item.get("releaseDate", "2024")[:4]) if item.get("releaseDate") else 2024,
                    "duration": duration_str,
                    "audio_url": item.get("previewUrl", ""),
                    "cover_url": item.get("artworkUrl100", ""),
                    "is_external": True
                })
            return {"tracks": tracks}
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"External API search failed: {str(e)}")

@app.post("/api/songs/import")
def import_song(song: SongImportRequest):
    if not song.title or not song.artist or not song.audio_url:
        raise HTTPException(status_code=400, detail="Title, artist, and audio URL are required to import")
    try:
        song_id = database.import_external_song(
            title=song.title,
            artist=song.artist,
            album=song.album,
            genre=song.genre,
            release_year=song.release_year,
            duration=song.duration,
            audio_url=song.audio_url,
            cover_url=song.cover_url
        )
        return {"id": song_id, "message": "Song successfully imported to local catalog!"}
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to import song: {str(e)}")

# Playlists
@app.get("/api/playlists")
def get_playlists(user_id: int):
    return {"playlists": database.get_playlists(user_id)}

@app.post("/api/playlists")
def create_new_playlist(playlist: PlaylistCreate):
    if not playlist.name.strip():
        raise HTTPException(status_code=400, detail="Playlist name cannot be empty")
    
    try:
        playlist_id = database.create_playlist(playlist.user_id, playlist.name)
        return {"id": playlist_id, "name": playlist.name, "message": "Playlist created!"}
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to create playlist: {str(e)}")

@app.delete("/api/playlists/{playlist_id}")
def remove_playlist(playlist_id: int, user_id: int):
    try:
        database.delete_playlist(playlist_id, user_id)
        return {"message": "Playlist deleted successfully"}
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to delete playlist: {str(e)}")

@app.get("/api/playlists/{playlist_id}/songs")
def list_playlist_songs(playlist_id: int, user_id: int):
    return {"songs": database.get_playlist_songs(playlist_id, user_id)}

@app.post("/api/playlists/{playlist_id}/songs")
def add_song_to_user_playlist(playlist_id: int, item: PlaylistSongAdd):
    try:
        database.add_song_to_playlist(playlist_id, item.song_id, item.user_id)
        return {"message": "Song added to playlist"}
    except PermissionError as pe:
        raise HTTPException(status_code=403, detail=str(pe))
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to add song: {str(e)}")

@app.delete("/api/playlists/{playlist_id}/songs/{song_id}")
def remove_song_from_user_playlist(playlist_id: int, song_id: int, user_id: int):
    try:
        database.remove_song_from_playlist(playlist_id, song_id, user_id)
        return {"message": "Song removed from playlist"}
    except PermissionError as pe:
        raise HTTPException(status_code=403, detail=str(pe))
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to remove song: {str(e)}")

# Recommendations
@app.get("/api/recommendations")
def get_recommendations(user_id: int, rec_type: str = "content", limit: int = 12):
    if rec_type == "popularity":
        recs = database.get_popular_songs(limit)
        for r in recs:
            r['recommendation_reason'] = "Highly rated by general listeners."
            # Set match score as a function of average rating (e.g. 5★ = 100%, 4★ = 80%)
            r['match_score'] = round((r.get('avg_rating') or 4.0) * 20.0, 1)
        return {"recommendations": recs}
        
    elif rec_type == "content":
        recs = recommender.get_content_based_recommendations(user_id, limit)
        return {"recommendations": recs}
        
    elif rec_type == "collaborative":
        recs = recommender.get_collaborative_recommendations(user_id, limit)
        return {"recommendations": recs}
        
    else:
        raise HTTPException(status_code=400, detail="Invalid recommendation type. Choose content, collaborative, or popularity")

# Analytics
@app.get("/api/analytics")
def get_user_analytics(user_id: int):
    try:
        genre_dist = database.get_genre_distribution(user_id)
        audio_feats = database.get_audio_feature_averages(user_id)
        
        # Calculate summary statistics
        ratings = database.get_user_ratings(user_id)
        playlists = database.get_playlists(user_id)
        
        # Default empty averages if user has no high-rated songs
        if not audio_feats:
            audio_feats = {
                "danceability": 0.5,
                "energy": 0.5,
                "tempo": 120.0,
                "count": 0
            }
            
        return {
            "ratings_count": len(ratings),
            "playlists_count": len(playlists),
            "genre_distribution": genre_dist,
            "audio_feature_averages": audio_feats
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to retrieve analytics: {str(e)}")

# Serve Static App Index Page
@app.get("/")
def serve_index():
    static_file_path = os.path.join(os.path.dirname(__file__), "static", "index.html")
    if os.path.exists(static_file_path):
        return FileResponse(static_file_path, headers={"Cache-Control": "no-store, no-cache, must-revalidate, max-age=0"})
    return {"message": "Music Recommendation System API is active. Frontend static files are not yet created."}

# Mount static files directory
static_dir = os.path.join(os.path.dirname(__file__), "static")
if not os.path.exists(static_dir):
    os.makedirs(static_dir)

app.mount("/static", StaticFiles(directory=static_dir), name="static")
