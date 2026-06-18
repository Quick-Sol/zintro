import pandas as pd
import numpy as np
import database

def get_content_based_recommendations(user_id: int, limit: int = 10) -> list:
    """
    Generate content-based recommendations for a user.
    Uses: song genre, danceability, energy, and tempo.
    1. Collect user's ratings (focus on ratings >= 3).
    2. Build a user profile vector by averaging features of high-rated songs.
    3. Compute cosine similarity between the user profile and all songs.
    4. Return top unrated songs with similarity scores.
    """
    # 1. Fetch user's rating history
    user_ratings = database.get_user_ratings(user_id)
    if not user_ratings:
        # Cold start fallback to popular songs
        popular = database.get_popular_songs(limit)
        for p in popular:
            p['recommendation_reason'] = "Popular choice on the system"
            p['match_score'] = 85.0
        return popular

    # Extract rated song IDs and ratings
    rated_song_ids = [r['id'] for r in user_ratings]
    
    # Filter highly-rated songs to build profile (prefer 4-5 stars, fallback to 3+ if none)
    high_rated_songs = [r for r in user_ratings if r['rating'] >= 4]
    if not high_rated_songs:
        high_rated_songs = [r for r in user_ratings if r['rating'] >= 3]
    if not high_rated_songs:
        high_rated_songs = user_ratings # Take anything they rated if all are low

    # 2. Load all songs
    all_songs = database.get_all_songs()
    if not all_songs:
        return []
        
    df_songs = pd.DataFrame(all_songs)
    
    # Genres one-hot encoding
    genres_dummies = pd.get_dummies(df_songs['genre'], prefix='genre').astype(float)
    
    # Normalize features
    # Danceability & Energy are already 0-1. Min-max scale tempo.
    min_tempo = df_songs['tempo'].min()
    max_tempo = df_songs['tempo'].max()
    tempo_range = max_tempo - min_tempo if max_tempo != min_tempo else 1.0
    df_songs['norm_tempo'] = (df_songs['tempo'] - min_tempo) / tempo_range
    
    # Release year normalization
    min_year = df_songs['release_year'].min()
    max_year = df_songs['release_year'].max()
    year_range = max_year - min_year if max_year != min_year else 1.0
    df_songs['norm_year'] = (df_songs['release_year'] - min_year) / year_range

    # Combine features
    feature_cols = ['danceability', 'energy', 'norm_tempo', 'norm_year'] + list(genres_dummies.columns)
    df_features = pd.concat([df_songs[['id', 'title', 'artist']], df_songs[['danceability', 'energy', 'norm_tempo', 'norm_year']], genres_dummies], axis=1)
    
    # Set ID as index for easier indexing
    df_features.set_index('id', inplace=True)
    df_songs.set_index('id', inplace=True)

    # 4. Build user vector
    user_song_ids = [s['id'] for s in high_rated_songs]
    user_song_ratings = [s['rating'] for s in high_rated_songs]
    
    # Get features of user's liked songs
    user_song_features = df_features.loc[user_song_ids, feature_cols]
    
    # Weighted average of features based on user ratings
    weights = np.array(user_song_ratings).reshape(-1, 1)
    weighted_features = user_song_features.values * weights
    user_profile = weighted_features.sum(axis=0) / weights.sum()

    # 5. Compute cosine similarities
    all_features = df_features[feature_cols].values
    
    # Cosine Similarity: dot(A, B) / (norm(A) * norm(B))
    norms = np.linalg.norm(all_features, axis=1)
    profile_norm = np.linalg.norm(user_profile)
    
    # Guard division by zero
    if profile_norm == 0:
        profile_norm = 1.0
    norms[norms == 0] = 1.0
    
    similarities = np.dot(all_features, user_profile) / (norms * profile_norm)
    
    # Add similarity score back to dataframe
    df_songs['similarity'] = similarities
    
    # Filter out already rated songs
    recommendations_df = df_songs[~df_songs.index.isin(rated_song_ids)].copy()
    
    # Sort by similarity
    recommendations_df.sort_values(by='similarity', ascending=False, inplace=True)
    top_recs = recommendations_df.head(limit)
    
    # 6. Build response items and provide explanations ("Because you liked...")
    rec_list = []
    for song_id, row in top_recs.iterrows():
        # Find which of the user's rated songs this recommendation is most similar to
        rec_vector = df_features.loc[song_id, feature_cols].values
        best_rated_match = None
        max_sub_sim = -1.0
        
        for user_song in high_rated_songs:
            user_song_vec = df_features.loc[user_song['id'], feature_cols].values
            u_norm = np.linalg.norm(user_song_vec)
            r_norm = np.linalg.norm(rec_vector)
            u_norm = 1.0 if u_norm == 0 else u_norm
            r_norm = 1.0 if r_norm == 0 else r_norm
            
            sub_sim = np.dot(user_song_vec, rec_vector) / (u_norm * r_norm)
            if sub_sim > max_sub_sim:
                max_sub_sim = sub_sim
                best_rated_match = user_song
                
        reason = "Matches your listening profile."
        if best_rated_match:
            reason = f"Similar to '{best_rated_match['title']}' which you rated {best_rated_match['rating']}★"
            
        rec_list.append({
            "id": int(song_id),
            "title": row['title'],
            "artist": row['artist'],
            "album": row['album'],
            "genre": row['genre'],
            "release_year": int(row['release_year']),
            "duration": row['duration'],
            "danceability": float(row['danceability']),
            "energy": float(row['energy']),
            "tempo": float(row['tempo']),
            "match_score": round(float(row['similarity']) * 100, 1),
            "recommendation_reason": reason
        })
        
    return rec_list

def get_collaborative_recommendations(user_id: int, limit: int = 10) -> list:
    """
    Generate User-User Collaborative Filtering recommendations.
    1. Pivot rating data to make a User x Song rating matrix.
    2. Subtract user mean ratings to center ratings (mean-centering).
    3. Compute Cosine User-User similarities.
    4. For the active user, predict ratings for unrated songs using weighted average of neighbors.
    5. Fallback to Content-Based or Popularity if user ratings are low or overlaps are sparse.
    """
    all_ratings = database.get_all_ratings()
    
    # If not enough ratings exist, fall back to content-based
    if len(all_ratings) < 5:
        return get_content_based_recommendations(user_id, limit)
        
    df_ratings = pd.DataFrame(all_ratings)
    
    # Check if target user has ratings
    user_ratings = df_ratings[df_ratings['user_id'] == user_id]
    if user_ratings.empty:
        # New user fallback
        return get_content_based_recommendations(user_id, limit)
        
    # Create pivot table
    rating_matrix = df_ratings.pivot(index='user_id', columns='song_id', values='rating')
    
    # Verify target user is in the matrix
    if user_id not in rating_matrix.index:
        return get_content_based_recommendations(user_id, limit)
        
    # Get mean rating for each user
    user_means = rating_matrix.mean(axis=1)
    
    # Centered ratings (subtract user mean)
    rating_matrix_centered = rating_matrix.sub(user_means, axis=0).fillna(0)
    
    # Compute Cosine Similarity between users
    user_features = rating_matrix_centered.values
    norms = np.linalg.norm(user_features, axis=1)
    norms[norms == 0] = 1.0
    
    # Dot product of all users with target user
    target_idx = rating_matrix.index.get_loc(user_id)
    target_vector = user_features[target_idx]
    target_norm = norms[target_idx]
    
    if target_norm == 0:
        target_norm = 1.0
        
    # Similarities of all users with target user
    user_similarities = np.dot(user_features, target_vector) / (norms * target_norm)
    
    # Create Series for easy mapping
    sim_series = pd.Series(user_similarities, index=rating_matrix.index)
    # Exclude target user themselves
    sim_series = sim_series.drop(user_id)
    # Keep positive correlation neighbors
    sim_series = sim_series[sim_series > 0]
    
    # If no similar users found, fallback to content-based
    if sim_series.empty or len(sim_series) < 1:
        return get_content_based_recommendations(user_id, limit)
        
    # Songs rated by target user
    target_rated_songs = rating_matrix.loc[user_id].dropna().index.tolist()
    
    # Songs not rated by target user
    all_songs = database.get_all_songs()
    all_song_ids = [s['id'] for s in all_songs]
    unrated_songs = [s_id for s_id in all_song_ids if s_id not in target_rated_songs]
    
    # If they rated all songs, no recommendations
    if not unrated_songs:
        return []
        
    # Predict ratings for unrated songs
    predicted_ratings = {}
    
    for song_id in unrated_songs:
        # Get ratings for this song by other users
        song_ratings = rating_matrix[song_id].dropna()
        # Find overlap with our similar users
        overlapping_neighbors = sim_series.index.intersection(song_ratings.index)
        
        if overlapping_neighbors.empty:
            continue
            
        # Weighted average rating
        weights = sim_series.loc[overlapping_neighbors]
        neighbor_ratings = song_ratings.loc[overlapping_neighbors]
        
        sum_weights = weights.sum()
        if sum_weights > 0:
            pred_rating = np.dot(neighbor_ratings, weights) / sum_weights
            predicted_ratings[song_id] = pred_rating
            
    # If predictions are completely empty, fallback to content-based
    if not predicted_ratings:
        return get_content_based_recommendations(user_id, limit)
        
    # Sort predictions
    sorted_preds = sorted(predicted_ratings.items(), key=lambda x: x[1], reverse=True)[:limit]
    
    # Load song data and return
    df_songs = pd.DataFrame(all_songs).set_index('id')
    rec_list = []
    
    for song_id, pred in sorted_preds:
        row = df_songs.loc[song_id]
        
        # Determine the user who contributed most to this prediction
        song_ratings = rating_matrix[song_id].dropna()
        overlapping_neighbors = sim_series.index.intersection(song_ratings.index)
        best_neighbor_id = None
        max_contrib = -1.0
        
        for n_id in overlapping_neighbors:
            contrib = sim_series.loc[n_id] * song_ratings.loc[n_id]
            if contrib > max_contrib:
                max_contrib = contrib
                best_neighbor_id = n_id
                
        reason = "Recommended based on similar users' choices."
        if best_neighbor_id:
            neighbor_name = database.get_user_by_id(int(best_neighbor_id))['username']
            reason = f"Recommended based on ratings from listener '{neighbor_name}'"
            
        # Map predicted rating (1-5) to a match percentage (e.g. 5★ = 100%, 3★ = 60%, etc.)
        match_score = min(100.0, max(50.0, (pred / 5.0) * 100))
        
        rec_list.append({
            "id": int(song_id),
            "title": row['title'],
            "artist": row['artist'],
            "album": row['album'],
            "genre": row['genre'],
            "release_year": int(row['release_year']),
            "duration": row['duration'],
            "danceability": float(row['danceability']),
            "energy": float(row['energy']),
            "tempo": float(row['tempo']),
            "match_score": round(match_score, 1),
            "recommendation_reason": reason
        })
        
    # If list is empty, fallback
    if not rec_list:
        return get_content_based_recommendations(user_id, limit)
        
    return rec_list
