import os
import unittest
import database
import recommender

class TestMusicRecommendationSystem(unittest.TestCase):
    
    @classmethod
    def setUpClass(cls):
        # Set up the database file and initialize
        database.db_init()

    def test_database_seeding(self):
        """Test that songs are correctly seeded in the database with audio URLs."""
        songs_data = database.get_songs(limit=150)
        self.assertGreaterEqual(songs_data['total'], 100)
        
        # Test columns exist
        first_song = songs_data['songs'][0]
        self.assertIn('title', first_song)
        self.assertIn('artist', first_song)
        self.assertIn('genre', first_song)
        self.assertIn('danceability', first_song)
        self.assertIn('energy', first_song)
        self.assertIn('tempo', first_song)
        self.assertIn('audio_url', first_song)
        
        # Audio URL should be a valid web stream link
        self.assertTrue(first_song['audio_url'].startswith('http'))

    def test_user_authentication(self):
        """Test creating a user and verifying password hashing, email, and phone number."""
        username = "test_user_999"
        password = "secret_password"
        email = "test@domain.com"
        phone = "+1 (555) 019-2834"
        
        # Clean up user if exists
        conn = database.get_db_connection()
        conn.execute("DELETE FROM users WHERE username = ?;", (username,))
        conn.commit()
        conn.close()

        # Create user with new attributes
        user_id = database.create_user(username, password, email, phone)
        self.assertIsInstance(user_id, int)
        
        # Retrieve user
        user_db = database.get_user_by_username(username)
        self.assertIsNotNone(user_db)
        self.assertEqual(user_db['id'], user_id)
        self.assertEqual(user_db['email'], email)
        self.assertEqual(user_db['phone_number'], phone)
        
        # Verify hash
        hashed = database.hash_password(password)
        self.assertEqual(user_db['password_hash'], hashed)

        # Test Google OAuth Flow provisioning
        google_id = "google_test_id_555"
        g_user = database.find_or_create_google_user(google_id, "Google Name", "google@domain.com")
        self.assertIsNotNone(g_user)
        self.assertEqual(g_user['google_id'], google_id)
        self.assertEqual(g_user['email'], "google@domain.com")
        
        # Verify it finds the same user on second login
        g_user_repeat = database.find_or_create_google_user(google_id, "Google Name", "google@domain.com")
        self.assertEqual(g_user_repeat['id'], g_user['id'])

        # Clean up users
        conn = database.get_db_connection()
        conn.execute("DELETE FROM users WHERE username = ? OR google_id = ?;", (username, google_id))
        conn.commit()
        conn.close()

    def test_ratings_and_playlists(self):
        """Test song rating submission and playlist actions."""
        username = "test_user_rating"
        conn = database.get_db_connection()
        conn.execute("DELETE FROM users WHERE username = ?;", (username,))
        conn.commit()
        conn.close()

        user_id = database.create_user(username, "pass", "r@domain.com", "123-456")
        
        # Get a song ID
        songs_data = database.get_songs(limit=1)
        song_id = songs_data['songs'][0]['id']
        
        # Rate song
        database.add_rating(user_id, song_id, 5)
        
        # Verify rating
        rated_songs = database.get_user_ratings(user_id)
        self.assertEqual(len(rated_songs), 1)
        self.assertEqual(rated_songs[0]['rating'], 5)
        self.assertEqual(rated_songs[0]['id'], song_id)

        # Create Playlist
        pl_id = database.create_playlist(user_id, "Test Playlist")
        self.assertIsInstance(pl_id, int)
        
        # Add to Playlist
        database.add_song_to_playlist(pl_id, song_id, user_id)
        
        # Verify Playlist content
        pl_songs = database.get_playlist_songs(pl_id, user_id)
        self.assertEqual(len(pl_songs), 1)
        self.assertEqual(pl_songs[0]['id'], song_id)

        # Remove from Playlist
        database.remove_song_from_playlist(pl_id, song_id, user_id)
        pl_songs_after = database.get_playlist_songs(pl_id, user_id)
        self.assertEqual(len(pl_songs_after), 0)

        # Clean up user
        conn = database.get_db_connection()
        conn.execute("DELETE FROM users WHERE id = ?;", (user_id,))
        conn.commit()
        conn.close()

    def test_recommenders_logic(self):
        """Test recommendation systems run without error and give reasonable suggestions."""
        username = "recommender_tester"
        conn = database.get_db_connection()
        conn.execute("DELETE FROM users WHERE username = ?;", (username,))
        conn.commit()
        conn.close()
        
        user_id = database.create_user(username, "pass", "rec@domain.com", "123")
        
        all_songs = database.get_songs(limit=150)['songs']
        pop_song = next(s for s in all_songs if s['genre'] == 'Pop')
        rock_song = next(s for s in all_songs if s['genre'] == 'Rock')
        jazz_song = next(s for s in all_songs if s['genre'] == 'Jazz')
        
        database.add_rating(user_id, pop_song['id'], 5)
        database.add_rating(user_id, rock_song['id'], 4)
        database.add_rating(user_id, jazz_song['id'], 1)
        
        # Test Content-Based Recommender
        content_recs = recommender.get_content_based_recommendations(user_id, limit=5)
        self.assertEqual(len(content_recs), 5)
        
        # Recommended songs should not contain the rated songs
        rec_ids = [r['id'] for r in content_recs]
        self.assertNotIn(pop_song['id'], rec_ids)
        self.assertNotIn(rock_song['id'], rec_ids)
        self.assertNotIn(jazz_song['id'], rec_ids)
        
        # Recommendations should have match scores and reasons
        self.assertIn('match_score', content_recs[0])
        self.assertIn('recommendation_reason', content_recs[0])

        # Test Collaborative Recommender
        collab_recs = recommender.get_collaborative_recommendations(user_id, limit=5)
        self.assertGreater(len(collab_recs), 0)

        # Clean up test user
        conn = database.get_db_connection()
        conn.execute("DELETE FROM users WHERE id = ?;", (user_id,))
        conn.commit()
        conn.close()

    def test_external_song_import(self):
        """Test importing a song from external search API."""
        title = "External Search Test Song"
        artist = "External Artist"
        album = "External Album"
        genre = "Pop"
        release_year = 2024
        duration = "3:30"
        audio_url = "https://www.soundhelix.com/examples/mp3/SoundHelix-Song-12.mp3"
        cover_url = "https://is1-ssl.mzstatic.com/image/thumb/Music116/v4/0d/100x100bb.jpg"
        
        # Clean up if exists
        conn = database.get_db_connection()
        conn.execute("DELETE FROM songs WHERE title = ? AND artist = ?;", (title, artist))
        conn.commit()
        conn.close()
        
        # Import song
        song_id = database.import_external_song(
            title=title,
            artist=artist,
            album=album,
            genre=genre,
            release_year=release_year,
            duration=duration,
            audio_url=audio_url,
            cover_url=cover_url
        )
        self.assertIsInstance(song_id, int)
        
        # Retrieve it via get_songs
        songs_data = database.get_songs(search_query=title, limit=1)
        self.assertEqual(songs_data['total'], 1)
        song_db = songs_data['songs'][0]
        self.assertEqual(song_db['title'], title)
        self.assertEqual(song_db['artist'], artist)
        self.assertEqual(song_db['cover_url'], cover_url)
        self.assertEqual(song_db['audio_url'], audio_url)
        
        # Clean up
        conn = database.get_db_connection()
        conn.execute("DELETE FROM songs WHERE id = ?;", (song_id,))
        conn.commit()
        conn.close()

    def test_external_api_search(self):
        """Test calling the iTunes external search proxy route."""
        import main
        res = main.search_external_music(q="Drake")
        self.assertIn("tracks", res)
        # Should return list of tracks (if internet is connected)
        if len(res["tracks"]) > 0:
            track = res["tracks"][0]
            self.assertIn("title", track)
            self.assertIn("artist", track)
            self.assertIn("audio_url", track)
            self.assertIn("cover_url", track)
            self.assertTrue(track["is_external"])

if __name__ == '__main__':
    unittest.main()
