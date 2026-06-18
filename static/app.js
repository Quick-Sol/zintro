/* ==========================================
   BeatStream Frontend Application JavaScript
   ========================================== */

// --- Global Application State ---
const state = {
    currentUser: null, // { id, username }
    currentSection: 'dashboard',
    
    // Discover section paging & filters
    songs: [],
    searchQuery: '',
    selectedGenre: '',
    currentPage: 1,
    limit: 10,
    totalSongs: 0,
    
    // Recommendations section
    recommendations: [],
    selectedAlgo: 'content', // 'content', 'collaborative', 'popularity'
    
    // Playlists section
    playlists: [],
    selectedPlaylistId: null,
    currentPlaylistSongs: [],
    
    // Online API Search results
    apiSearchResults: [],
    
    // Simulated Player state
    playingTrack: null,
    isPlaying: false,
    playerDuration: 180, // default 3 min in seconds
    playerCurrentTime: 0,
    playerTimer: null,
    volume: 80,
    playlistQueue: [],
    currentQueueIndex: -1,
    
    // Chart.js Instances
    genreChart: null,
    featuresChart: null
};

// Canvas Visualizer Variables
let canvas, ctx, animationFrameId;
let audioElement;
let audioCtx, analyser, audioSource, gainNode;

// --- Initialization ---
document.addEventListener('DOMContentLoaded', () => {
    // Reference HTML5 Audio element
    audioElement = document.getElementById('real-audio');
    
    // Bind HTML5 audio events
    audioElement.addEventListener('timeupdate', () => {
        state.playerCurrentTime = Math.floor(audioElement.currentTime);
        updatePlayerTimeProgress();
    });
    audioElement.addEventListener('loadedmetadata', () => {
        state.playerDuration = Math.floor(audioElement.duration) || 180;
        updatePlayerUI();
    });
    audioElement.addEventListener('ended', () => {
        playNextTrack();
    });
    audioElement.addEventListener('play', () => {
        state.isPlaying = true;
        updatePlayerUI();
        drawVisualizerFrame();
    });
    audioElement.addEventListener('pause', () => {
        state.isPlaying = false;
        updatePlayerUI();
    });

    // Check if user is already logged in
    const cachedUser = localStorage.getItem('beatstream_user');
    if (cachedUser) {
        state.currentUser = JSON.parse(cachedUser);
        showApp();
    } else {
        showAuth();
    }
    
    // Initialize navigation clicks
    document.querySelectorAll('.nav-item').forEach(item => {
        item.addEventListener('click', (e) => {
            const section = e.currentTarget.getAttribute('data-section');
            navigateToSection(section);
        });
    });

    // Initialize clock
    updateClock();
    setInterval(updateClock, 1000);

    // Initialize Canvas for Player
    initCanvasVisualizer();
});

// Update System Clock in Header
function updateClock() {
    const clockEl = document.getElementById('current-time');
    if (clockEl) {
        const now = new Date();
        clockEl.textContent = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    }
}

// --- Auth Section Logic ---
function switchAuthTab(tab) {
    const loginTab = document.getElementById('tab-login');
    const registerTab = document.getElementById('tab-register');
    const submitBtn = document.getElementById('auth-submit-btn');
    const regFields = document.querySelectorAll('.register-only');
    const emailInput = document.getElementById('email');
    const phoneInput = document.getElementById('phone');
    
    // Clear alerts
    document.getElementById('auth-error').classList.add('hidden');
    document.getElementById('auth-success').classList.add('hidden');

    if (tab === 'login') {
        loginTab.classList.add('active');
        registerTab.classList.remove('active');
        submitBtn.querySelector('span').textContent = 'Sign In';
        regFields.forEach(f => f.classList.add('hidden'));
        emailInput.required = false;
        phoneInput.required = false;
    } else {
        registerTab.classList.add('active');
        loginTab.classList.remove('active');
        submitBtn.querySelector('span').textContent = 'Create Account';
        regFields.forEach(f => f.classList.remove('hidden'));
        emailInput.required = true;
        phoneInput.required = true;
    }
}

async function handleAuthSubmit(event) {
    event.preventDefault();
    const usernameInput = document.getElementById('username').value.trim();
    const passwordInput = document.getElementById('password').value;
    const isLogin = document.getElementById('tab-login').classList.contains('active');
    
    const errorEl = document.getElementById('auth-error');
    const successEl = document.getElementById('auth-success');
    errorEl.classList.add('hidden');
    successEl.classList.add('hidden');

    const bodyData = { username: usernameInput, password: passwordInput };

    if (!isLogin) {
        const emailVal = document.getElementById('email').value.trim();
        const phoneVal = document.getElementById('phone').value.trim();
        
        if (!usernameInput || !passwordInput || !emailVal || !phoneVal) {
            errorEl.textContent = 'Please fill out all fields.';
            errorEl.classList.remove('hidden');
            return;
        }
        bodyData.email = emailVal;
        bodyData.phone_number = phoneVal;
    } else {
        if (!usernameInput || !passwordInput) {
            errorEl.textContent = 'Please fill out all fields.';
            errorEl.classList.remove('hidden');
            return;
        }
    }

    const endpoint = isLogin ? '/api/auth/login' : '/api/auth/register';
    
    try {
        const response = await fetch(endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(bodyData)
        });
        
        const data = await response.json();
        
        if (!response.ok) {
            throw new Error(data.detail || 'Authentication failed');
        }

        if (isLogin) {
            // Logged in
            state.currentUser = { id: data.id, username: data.username };
            localStorage.setItem('beatstream_user', JSON.stringify(state.currentUser));
            showToast(`Welcome back, ${data.username}!`);
            showApp();
        } else {
            // Registered successfully
            successEl.textContent = 'Account created successfully! Switching to Login...';
            successEl.classList.remove('hidden');
            setTimeout(() => {
                switchAuthTab('login');
                document.getElementById('password').value = '';
                document.getElementById('email').value = '';
                document.getElementById('phone').value = '';
            }, 1500);
        }
    } catch (err) {
        errorEl.textContent = err.message;
        errorEl.classList.remove('hidden');
    }
}

function handleLogout() {
    localStorage.removeItem('beatstream_user');
    state.currentUser = null;
    
    // Stop player
    if (state.isPlaying) togglePlayState();
    state.playingTrack = null;
    updatePlayerUI();
    
    showToast('Signed out successfully.');
    showAuth();
}

function showAuth() {
    document.getElementById('auth-container').classList.remove('hidden');
    document.getElementById('app-container').classList.add('hidden');
}

function showApp() {
    document.getElementById('auth-container').classList.add('hidden');
    document.getElementById('app-container').classList.remove('hidden');
    
    // Set Profile Info
    document.getElementById('user-display-name').textContent = state.currentUser.username;
    document.getElementById('user-avatar').textContent = state.currentUser.username.substring(0,2).toUpperCase();
    document.getElementById('welcome-username').textContent = state.currentUser.username;
    
    // Reset Navigation
    navigateToSection('dashboard');
    
    // Seed Genres Dropdown
    loadGenres();
}

// --- Navigation ---
function navigateToSection(sectionId) {
    state.currentSection = sectionId;
    
    // Update active nav item
    document.querySelectorAll('.nav-item').forEach(item => {
        if (item.getAttribute('data-section') === sectionId) {
            item.classList.add('active');
        } else {
            item.classList.remove('active');
        }
    });
    
    // Toggle Section visibility
    document.querySelectorAll('.content-section').forEach(sec => {
        if (sec.id === `section-${sectionId}`) {
            sec.classList.remove('hidden');
        } else {
            sec.classList.add('hidden');
        }
    });
    
    // Clear global search input if switching away from discover
    if (sectionId !== 'discover') {
        document.getElementById('global-search').value = '';
        state.searchQuery = '';
    }

    // Trigger loads for specific sections
    if (sectionId === 'dashboard') {
        loadDashboardData();
    } else if (sectionId === 'discover') {
        loadDiscoverTracks();
    } else if (sectionId === 'recommendations') {
        loadRecommendations();
    } else if (sectionId === 'playlists') {
        loadPlaylistsData();
    } else if (sectionId === 'analytics') {
        loadAnalyticsData();
    } else if (sectionId === 'online-search') {
        // Ready for search
    }
    
    // Trigger icons render
    lucide.createIcons();
}

// --- API Helpers ---
async function fetchAPI(url, options = {}) {
    const response = await fetch(url, options);
    const data = await response.json();
    if (!response.ok) {
        throw new Error(data.detail || 'API request failed');
    }
    return data;
}

// --- Core Section Handlers ---

// 1. Dashboard Loading
async function loadDashboardData() {
    try {
        const analytics = await fetchAPI(`/api/analytics?user_id=${state.currentUser.id}`);
        
        // Populate stats count
        document.getElementById('stat-ratings-count').textContent = analytics.ratings_count;
        document.getElementById('stat-playlists-count').textContent = analytics.playlists_count;
        
        // Favorite genre
        let favGenre = '-';
        if (analytics.genre_distribution && analytics.genre_distribution.length > 0) {
            favGenre = analytics.genre_distribution[0].genre;
        }
        document.getElementById('stat-favorite-genre').textContent = favGenre;

        // Fetch Quick Recommendations (Content-based top 4)
        const recsData = await fetchAPI(`/api/recommendations?user_id=${state.currentUser.id}&rec_type=content&limit=4`);
        renderSongList('dashboard-recs-list', recsData.recommendations, 'rec');

        // Fetch user's rated songs (recent top 4)
        const userRatings = await fetchAPI(`/api/songs?user_id=${state.currentUser.id}&limit=1000`);
        // Filter songs rated by user and sort by rating desc
        const ratedSongs = userRatings.songs.filter(s => s.user_rating !== null);
        ratedSongs.sort((a, b) => b.user_rating - a.user_rating);
        
        const topRated = ratedSongs.slice(0, 4).map(s => ({
            ...s,
            rating: s.user_rating
        }));
        
        renderSongList('dashboard-recent-ratings', topRated, 'rating');

        // Fetch Spotlight tracks for Honey Singh and Karan Aujla
        const spotlightList = document.getElementById('dashboard-spotlight-list');
        if (spotlightList) {
            spotlightList.innerHTML = '<p class="loading-placeholder">Loading spotlight hits...</p>';
            try {
                const spotlightTracks = userRatings.songs.filter(s => 
                    s.artist.toLowerCase().includes('honey singh') || 
                    s.artist.toLowerCase().includes('karan aujla')
                );
                
                spotlightList.innerHTML = '';
                if (spotlightTracks.length === 0) {
                    spotlightList.innerHTML = '<p class="loading-placeholder">No spotlight tracks found in local catalog.</p>';
                } else {
                    spotlightTracks.forEach(song => {
                        const card = document.createElement('div');
                        card.className = 'widget-item';
                        card.style.padding = '10px 12px';
                        card.style.background = 'rgba(255, 255, 255, 0.02)';
                        card.style.border = '1px solid var(--border-glass)';
                        card.style.borderRadius = 'var(--border-radius-md)';
                        card.style.display = 'flex';
                        card.style.alignItems = 'center';
                        card.style.justifyContent = 'space-between';
                        card.style.cursor = 'pointer';
                        card.onclick = () => playTrack(song, spotlightTracks);
                        
                        const coverHTML = song.cover_url
                            ? `<img src="${song.cover_url}" alt="Cover" style="width: 40px; height: 40px; border-radius: 6px; object-fit: cover;">`
                            : `<div class="widget-cover-placeholder" style="width: 40px; height: 40px; display: flex; align-items: center; justify-content: center; background: rgba(255,255,255,0.05); border-radius: 6px;"><i data-lucide="music-4"></i></div>`;
                        
                        card.innerHTML = `
                            <div style="display: flex; align-items: center; gap: 10px; overflow: hidden; flex: 1;">
                                ${coverHTML}
                                <div style="display: flex; flex-direction: column; overflow: hidden;">
                                    <span style="font-size: 0.8rem; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: var(--text-primary);">${escapeHTML(song.title)}</span>
                                    <span style="font-size: 0.7rem; color: var(--text-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; margin-top: 1px;">${escapeHTML(song.artist)}</span>
                                </div>
                            </div>
                            <div style="color: var(--secondary); display: flex; align-items: center; margin-left: 10px;">
                                <i data-lucide="play-circle" style="width: 20px; height: 20px;"></i>
                            </div>
                        `;
                        spotlightList.appendChild(card);
                    });
                }
            } catch (spotlightErr) {
                console.error("Failed to render spotlight section:", spotlightErr);
                spotlightList.innerHTML = '<p class="error-text">Failed to load spotlight tracks</p>';
            }
        }
    } catch (err) {
        console.error(err);
        showToast('Error loading dashboard statistics', 'error');
    }
}

// 2. Discover Loading
async function loadGenres() {
    try {
        const data = await fetchAPI('/api/songs/genres');
        const filterDropdown = document.getElementById('genre-filter');
        // Clear except first
        filterDropdown.innerHTML = '<option value="">All Genres</option>';
        data.genres.forEach(genre => {
            const opt = document.createElement('option');
            opt.value = genre;
            opt.textContent = genre;
            filterDropdown.appendChild(opt);
        });
    } catch (err) {
        console.error("Failed to load genres:", err);
    }
}

async function loadDiscoverTracks(resetPage = false) {
    if (resetPage) state.currentPage = 1;
    
    const offset = (state.currentPage - 1) * state.limit;
    let url = `/api/songs?user_id=${state.currentUser.id}&limit=${state.limit}&offset=${offset}`;
    
    if (state.searchQuery) url += `&search=${encodeURIComponent(state.searchQuery)}`;
    if (state.selectedGenre) url += `&genre=${encodeURIComponent(state.selectedGenre)}`;
    
    try {
        const data = await fetchAPI(url);
        state.songs = data.songs;
        state.totalSongs = data.total;
        
        renderDiscoverTable();
    } catch (err) {
        console.error(err);
        showToast('Failed to load track list', 'error');
    }
}

function renderDiscoverTable() {
    const tbody = document.getElementById('discover-tracks-list');
    tbody.innerHTML = '';
    
    if (state.songs.length === 0) {
        tbody.innerHTML = `
            <tr>
                <td colspan="8" class="text-center" style="padding: 40px; color: var(--text-muted);">
                    No tracks found matching filter criteria.
                </td>
            </tr>
        `;
        return;
    }
    
    state.songs.forEach((song, idx) => {
        const tr = document.createElement('tr');
        
        // Play index
        const globalIdx = (state.currentPage - 1) * state.limit + idx;
        
        // Stars widget
        let starsHTML = '<div class="star-rating">';
        for (let i = 1; i <= 5; i++) {
            const isActive = song.user_rating >= i ? 'active' : '';
            starsHTML += `<span class="star ${isActive}" onclick="rateSong(${song.id}, ${i})">★</span>`;
        }
        starsHTML += '</div>';

        tr.innerHTML = `
            <td>
                <button class="song-action-btn" onclick="playTrackDirectly(${song.id}, 'discover')" title="Play Track">
                    <i data-lucide="play-circle" style="color: var(--secondary); width: 22px; height: 22px;"></i>
                </button>
            </td>
            <td><strong>${escapeHTML(song.title)}</strong></td>
            <td>${escapeHTML(song.artist)}</td>
            <td>${escapeHTML(song.album || 'Single')}</td>
            <td><span class="song-genre-badge">${escapeHTML(song.genre)}</span></td>
            <td>${song.duration}</td>
            <td>${starsHTML}</td>
            <td>
                <div class="song-item-actions">
                    <button class="song-action-btn" onclick="openAddToPlaylistModal(${song.id}, '${escapeQuote(song.title)}', '${escapeQuote(song.artist)}')" title="Add to Playlist">
                        <i data-lucide="plus"></i>
                    </button>
                </div>
            </td>
        `;
        tbody.appendChild(tr);
    });
    
    // Update pagination info
    const totalPages = Math.ceil(state.totalSongs / state.limit);
    document.getElementById('page-info').textContent = `Page ${state.currentPage} of ${totalPages || 1}`;
    document.getElementById('prev-page').disabled = state.currentPage === 1;
    document.getElementById('next-page').disabled = state.currentPage >= totalPages;
    
    lucide.createIcons();
}

function changePage(direction) {
    const totalPages = Math.ceil(state.totalSongs / state.limit);
    const targetPage = state.currentPage + direction;
    if (targetPage >= 1 && targetPage <= totalPages) {
        state.currentPage = targetPage;
        loadDiscoverTracks();
    }
}

function handleGlobalSearch(event) {
    state.searchQuery = event.target.value;
    // Debounce/search on Enter key or simple typing
    if (state.currentSection !== 'discover') {
        navigateToSection('discover');
    } else {
        loadDiscoverTracks(true);
    }
}

function handleDiscoverSearch() {
    loadDiscoverTracks(true);
}

// 3. Rate a Song
async function rateSong(songId, rating) {
    try {
        await fetchAPI('/api/songs/rate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ user_id: state.currentUser.id, song_id: songId, rating })
        });
        
        showToast(`Rated track ${rating} ★`);
        
        // Re-load current view
        if (state.currentSection === 'discover') {
            loadDiscoverTracks();
        } else if (state.currentSection === 'dashboard') {
            loadDashboardData();
        } else if (state.currentSection === 'recommendations') {
            loadRecommendations();
        }
    } catch (err) {
        console.error(err);
        showToast('Failed to save rating', 'error');
    }
}

// 4. AI Recommender Section
function selectAlgo(algoType) {
    state.selectedAlgo = algoType;
    
    // Toggle active pill styling
    document.querySelectorAll('.algo-pill').forEach(pill => {
        if (pill.getAttribute('data-algo') === algoType) {
            pill.classList.add('active');
        } else {
            pill.classList.remove('active');
        }
    });
    
    // Update Description Panel text
    const descEl = document.getElementById('algo-description');
    if (algoType === 'content') {
        descEl.innerHTML = `
            Analyzing songs you rated high (3-5★) to formulate your preference vector of <strong>danceability</strong>, <strong>energy</strong>, <strong>tempo</strong> and <strong>genre</strong>. Cross-references other songs using Cosine Similarity math.
        `;
    } else if (algoType === 'collaborative') {
        descEl.innerHTML = `
            Scans the entire database to find neighbors with high overlap rating habits. Recommends songs they rated highly that you have not heard yet, weighted by user-user similarity weights.
        `;
    } else if (algoType === 'popularity') {
        descEl.innerHTML = `
            Aggregates globally submitted user ratings. Recommends songs with high weighted scores, using Bayesian average formula calculation: <code>score = (v*R + m*C) / (v+m)</code>.
        `;
    }
    
    loadRecommendations();
}

async function loadRecommendations() {
    const grid = document.getElementById('recs-grid');
    grid.innerHTML = '<p class="loading-placeholder">Computing recommended lists vectors...</p>';
    
    try {
        const data = await fetchAPI(`/api/recommendations?user_id=${state.currentUser.id}&rec_type=${state.selectedAlgo}&limit=12`);
        state.recommendations = data.recommendations;
        
        grid.innerHTML = '';
        if (state.recommendations.length === 0) {
            grid.innerHTML = `
                <div class="glass-panel text-center" style="grid-column: 1 / -1; padding: 40px; color: var(--text-muted);">
                    No recommendations found. Rate a few songs with high stars to bootstrap the Content / Collaborative engines!
                </div>
            `;
            return;
        }
        
        state.recommendations.forEach(song => {
            const card = document.createElement('div');
            card.className = 'rec-card glass-panel';
            
            card.innerHTML = `
                <div class="rec-card-header">
                    <span class="song-genre-badge">${escapeHTML(song.genre)}</span>
                    <div class="score-circle">
                        <span class="val">${song.match_score}%</span>
                        <span class="lbl">match</span>
                    </div>
                </div>
                
                <div class="rec-card-body">
                    <h3>${escapeHTML(song.title)}</h3>
                    <p class="artist">by ${escapeHTML(song.artist)}</p>
                    <div class="rec-reason">
                        <i data-lucide="info" style="width: 12px; height: 12px; display: inline; vertical-align: middle; margin-right: 4px;"></i>
                        <span>${escapeHTML(song.recommendation_reason)}</span>
                    </div>
                </div>
                
                <div class="rec-card-footer">
                    <span class="rec-details-pill">${song.duration} • ${song.release_year}</span>
                    <div class="rec-card-actions">
                        <button class="song-action-btn" onclick="playTrackDirectly(${song.id}, 'recs')" title="Play Track">
                            <i data-lucide="play-circle" style="color: var(--secondary); width: 22px; height: 22px;"></i>
                        </button>
                        <button class="song-action-btn" onclick="openAddToPlaylistModal(${song.id}, '${escapeQuote(song.title)}', '${escapeQuote(song.artist)}')" title="Add to Playlist">
                            <i data-lucide="plus"></i>
                        </button>
                    </div>
                </div>
            `;
            grid.appendChild(card);
        });
        
        lucide.createIcons();
    } catch (err) {
        console.error(err);
        grid.innerHTML = '<p class="error-text">Failed to fetch recommendations.</p>';
    }
}

// 5. Playlists Section Handlers
async function loadPlaylistsData() {
    try {
        const data = await fetchAPI(`/api/playlists?user_id=${state.currentUser.id}`);
        state.playlists = data.playlists;
        
        renderPlaylistsSidebar();
        
        // Auto-select first playlist if we haven't selected one
        if (state.playlists.length > 0 && state.selectedPlaylistId === null) {
            selectPlaylist(state.playlists[0].id);
        } else if (state.selectedPlaylistId !== null) {
            selectPlaylist(state.selectedPlaylistId);
        } else {
            renderEmptyPlaylistView();
        }
    } catch (err) {
        console.error(err);
        showToast('Failed to load playlists', 'error');
    }
}

function renderPlaylistsSidebar() {
    const listContainer = document.getElementById('playlists-sidebar-list');
    listContainer.innerHTML = '';
    
    if (state.playlists.length === 0) {
        listContainer.innerHTML = '<p class="loading-placeholder" style="padding: 20px 10px;">No custom playlists</p>';
        return;
    }
    
    state.playlists.forEach(pl => {
        const btn = document.createElement('button');
        btn.className = `playlist-list-item ${state.selectedPlaylistId === pl.id ? 'active' : ''}`;
        btn.onclick = () => selectPlaylist(pl.id);
        
        btn.innerHTML = `
            <i data-lucide="list-music"></i>
            <div class="playlist-list-item-meta">
                <span class="name">${escapeHTML(pl.name)}</span>
                <span class="count">${pl.song_count} track${pl.song_count === 1 ? '' : 's'}</span>
            </div>
        `;
        listContainer.appendChild(btn);
    });
    
    lucide.createIcons();
}

async function selectPlaylist(playlistId) {
    state.selectedPlaylistId = playlistId;
    
    // Update active visual classes in sidebar
    document.querySelectorAll('.playlist-list-item').forEach(item => {
        item.classList.remove('active');
    });
    
    // Render loading state
    const tbody = document.getElementById('playlist-songs-list');
    tbody.innerHTML = `<tr><td colspan="6" class="text-center" style="padding: 40px; color: var(--text-muted);">Loading playlist tracks...</td></tr>`;

    try {
        // Find playlist meta details locally
        const playlistMeta = state.playlists.find(p => p.id === playlistId);
        if (!playlistMeta) return;

        document.getElementById('current-playlist-name').textContent = playlistMeta.name;
        document.getElementById('current-playlist-stats').textContent = `${playlistMeta.song_count} track${playlistMeta.song_count === 1 ? '' : 's'} • Created recently`;
        
        // Enable delete button
        document.getElementById('delete-playlist-btn').style.display = 'block';

        // Load songs
        const data = await fetchAPI(`/api/playlists/${playlistId}/songs?user_id=${state.currentUser.id}`);
        state.currentPlaylistSongs = data.songs;
        
        // Re-render sidebar items to show potential count update
        renderPlaylistsSidebar();
        
        // Populate songs table
        tbody.innerHTML = '';
        if (state.currentPlaylistSongs.length === 0) {
            tbody.innerHTML = `
                <tr>
                    <td colspan="6" class="text-center" style="padding: 40px; color: var(--text-muted);">
                        Playlist is empty. Add songs to it from the Discover or AI Recommendation screens.
                    </td>
                </tr>
            `;
            return;
        }

        state.currentPlaylistSongs.forEach((song, idx) => {
            const tr = document.createElement('tr');
            tr.innerHTML = `
                <td>
                    <button class="song-action-btn" onclick="playTrackDirectly(${song.id}, 'playlist')" title="Play Track">
                        <i data-lucide="play-circle" style="color: var(--secondary); width: 22px; height: 22px;"></i>
                    </button>
                </td>
                <td><strong>${escapeHTML(song.title)}</strong></td>
                <td>${escapeHTML(song.artist)}</td>
                <td>${escapeHTML(song.album || 'Single')}</td>
                <td><span class="song-genre-badge">${escapeHTML(song.genre)}</span></td>
                <td>
                    <button class="song-action-btn" onclick="removeSongFromPlaylist(${playlistId}, ${song.id})" title="Remove from Playlist" style="color: var(--text-danger);">
                        <i data-lucide="minus-circle"></i>
                    </button>
                </td>
            `;
            tbody.appendChild(tr);
        });
        
        lucide.createIcons();
    } catch (err) {
        console.error(err);
        showToast('Failed to load playlist songs', 'error');
    }
}

function renderEmptyPlaylistView() {
    document.getElementById('current-playlist-name').textContent = 'Select a Playlist';
    document.getElementById('current-playlist-stats').textContent = '0 tracks';
    document.getElementById('delete-playlist-btn').style.display = 'none';
    
    const tbody = document.getElementById('playlist-songs-list');
    tbody.innerHTML = `
        <tr>
            <td colspan="6" class="text-center" style="padding: 40px; color: var(--text-muted);">
                No playlists selected. Create a new playlist or select one from the sidebar list.
            </td>
        </tr>
    `;
}

async function deleteCurrentPlaylist() {
    if (!state.selectedPlaylistId) return;
    
    if (!confirm('Are you sure you want to delete this playlist?')) return;
    
    try {
        await fetchAPI(`/api/playlists/${state.selectedPlaylistId}?user_id=${state.currentUser.id}`, {
            method: 'DELETE'
        });
        
        showToast('Playlist deleted');
        state.selectedPlaylistId = null;
        loadPlaylistsData();
    } catch (err) {
        console.error(err);
        showToast('Failed to delete playlist', 'error');
    }
}

async function removeSongFromPlaylist(playlistId, songId) {
    try {
        await fetchAPI(`/api/playlists/${playlistId}/songs/${songId}?user_id=${state.currentUser.id}`, {
            method: 'DELETE'
        });
        
        showToast('Song removed from playlist');
        
        // Refresh active playlist
        // We need to fetch playlists data again to update counts
        const data = await fetchAPI(`/api/playlists?user_id=${state.currentUser.id}`);
        state.playlists = data.playlists;
        
        selectPlaylist(playlistId);
    } catch (err) {
        console.error(err);
        showToast('Failed to remove song', 'error');
    }
}

// 6. Analytics Visualizations
async function loadAnalyticsData() {
    try {
        const data = await fetchAPI(`/api/analytics?user_id=${state.currentUser.id}`);
        
        renderGenreChart(data.genre_distribution);
        renderFeaturesChart(data.audio_feature_averages);
        renderTasteAnalysisSummary(data.genre_distribution, data.audio_feature_averages);
    } catch (err) {
        console.error(err);
        showToast('Failed to load listener analytics profiles', 'error');
    }
}

function renderGenreChart(genreDist) {
    const ctxCanvas = document.getElementById('genreChart').getContext('2d');
    
    if (state.genreChart) {
        state.genreChart.destroy();
    }
    
    if (!genreDist || genreDist.length === 0) {
        // Render empty state text inside container
        return;
    }
    
    const labels = genreDist.map(g => g.genre);
    const counts = genreDist.map(g => g.count);
    
    // Vibrant glassmorphic colors
    const backgroundColors = [
        'rgba(139, 92, 246, 0.65)', // Purple
        'rgba(6, 182, 212, 0.65)',  // Cyan
        'rgba(236, 72, 153, 0.65)', // Pink
        'rgba(16, 185, 129, 0.65)', // Green
        'rgba(245, 158, 11, 0.65)', // Orange
        'rgba(239, 68, 68, 0.65)'   // Red
    ];
    
    state.genreChart = new Chart(ctxCanvas, {
        type: 'doughnut',
        data: {
            labels: labels,
            datasets: [{
                data: counts,
                backgroundColor: backgroundColors.slice(0, labels.length),
                borderWidth: 1,
                borderColor: 'rgba(255, 255, 255, 0.1)'
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: {
                    position: 'bottom',
                    labels: {
                        color: '#cbd5e1',
                        font: { family: 'Plus Jakarta Sans', size: 11 }
                    }
                }
            }
        }
    });
}

function renderFeaturesChart(features) {
    const ctxCanvas = document.getElementById('featuresChart').getContext('2d');
    
    if (state.featuresChart) {
        state.featuresChart.destroy();
    }
    
    // Radar values
    const dataVals = [
        features.danceability,
        features.energy,
        features.tempo / 200 // Normalizing tempo (BPM) between 0 and 1 (assume 200 BPM max)
    ];

    state.featuresChart = new Chart(ctxCanvas, {
        type: 'radar',
        data: {
            labels: ['Danceability', 'Energy', 'Tempo (BPM Normalized)'],
            datasets: [
                {
                    label: 'Your Acoustic Profile',
                    data: dataVals,
                    backgroundColor: 'rgba(139, 92, 246, 0.25)',
                    borderColor: 'rgba(139, 92, 246, 0.85)',
                    borderWidth: 2,
                    pointBackgroundColor: '#c084fc',
                    pointBorderColor: '#fff'
                },
                {
                    label: 'System Standard (Average)',
                    data: [0.55, 0.60, 0.60], // Static fallback comparison representing average track characteristics
                    backgroundColor: 'rgba(6, 182, 212, 0.1)',
                    borderColor: 'rgba(6, 182, 212, 0.5)',
                    borderWidth: 1.5,
                    pointBackgroundColor: '#22d3ee',
                    pointBorderColor: '#fff',
                    borderDash: [5, 5]
                }
            ]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            scales: {
                r: {
                    angleLines: { color: 'rgba(255, 255, 255, 0.08)' },
                    grid: { color: 'rgba(255, 255, 255, 0.08)' },
                    pointLabels: {
                        color: '#cbd5e1',
                        font: { family: 'Plus Jakarta Sans', size: 10, weight: '600' }
                    },
                    ticks: {
                        display: false,
                        max: 1.0,
                        min: 0.0,
                        stepSize: 0.2
                    },
                    suggestedMin: 0,
                    suggestedMax: 1
                }
            },
            plugins: {
                legend: {
                    position: 'bottom',
                    labels: {
                        color: '#cbd5e1',
                        font: { family: 'Plus Jakarta Sans', size: 10 }
                    }
                }
            }
        }
    });
}

function renderTasteAnalysisSummary(genreDist, features) {
    const summaryContainer = document.getElementById('taste-analysis-text');
    
    if (!genreDist || genreDist.length === 0) {
        summaryContainer.innerHTML = `
            <p>We need more ratings to construct your listening taste profile. Head over to the <strong>Discover Tracks</strong> tab and rate some tracks you enjoy!</p>
        `;
        return;
    }
    
    const topGenre = genreDist[0].genre;
    const isDancey = features.danceability > 0.65;
    const isEnergetic = features.energy > 0.65;
    const isChill = features.energy < 0.45;
    const isFast = features.tempo > 130;
    
    let descriptions = [];
    
    descriptions.push(`Your profile highlights a strong affinity for <strong>${topGenre}</strong> tracks, which represents your most rated genre.`);
    
    if (isEnergetic && isDancey) {
        descriptions.push("You heavily prefer highly danceable, energetic tracks that are perfect for workouts or dance parties.");
    } else if (isChill) {
        descriptions.push("You tend to prefer mellow, lower-energy music, leaning towards relaxing and instrumental profiles.");
    } else {
        descriptions.push("Your acoustic taste remains balanced between active, energetic tracks and chill, ambient listening profiles.");
    }
    
    if (isFast) {
        descriptions.push(`You prefer faster-paced music with an average speed of <strong>${Math.round(features.tempo)} BPM</strong>, adding urgency to your playlists.`);
    } else {
        descriptions.push(`Your preferred tempo hovers around a moderate <strong>${Math.round(features.tempo)} BPM</strong>, matching a relaxed walking rhythm.`);
    }

    summaryContainer.innerHTML = descriptions.map(desc => `
        <div class="taste-analysis-bullet">
            <i data-lucide="check-circle-2"></i>
            <p>${desc}</p>
        </div>
    `).join('');
    
    lucide.createIcons();
}

// --- Playlist Modals Logic ---
let activeModalTrackId = null;

function openCreatePlaylistModal() {
    document.getElementById('playlist-modal-error').classList.add('hidden');
    document.getElementById('playlist-name-input').value = '';
    document.getElementById('playlist-modal').classList.remove('hidden');
}

function closeCreatePlaylistModal() {
    document.getElementById('playlist-modal').classList.add('hidden');
}

async function submitCreatePlaylist() {
    const name = document.getElementById('playlist-name-input').value.trim();
    const errorEl = document.getElementById('playlist-modal-error');
    errorEl.classList.add('hidden');
    
    if (!name) {
        errorEl.textContent = 'Playlist name is required';
        errorEl.classList.remove('hidden');
        return;
    }
    
    try {
        await fetchAPI('/api/playlists', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ user_id: state.currentUser.id, name })
        });
        
        showToast(`Playlist '${name}' created!`);
        closeCreatePlaylistModal();
        
        // Reload playlists views depending on section
        if (state.currentSection === 'playlists') {
            loadPlaylistsData();
        }
    } catch (err) {
        errorEl.textContent = err.message;
        errorEl.classList.remove('hidden');
    }
}

// Add Track to Playlist modal
async function openAddToPlaylistModal(songId, trackTitle, trackArtist) {
    activeModalTrackId = songId;
    document.getElementById('add-track-title').textContent = trackTitle;
    document.getElementById('add-track-artist').textContent = trackArtist;
    
    const playlistsList = document.getElementById('modal-playlists-list');
    playlistsList.innerHTML = '<p class="loading-placeholder">Fetching your playlist lists...</p>';
    
    document.getElementById('add-to-playlist-modal').classList.remove('hidden');
    
    try {
        const data = await fetchAPI(`/api/playlists?user_id=${state.currentUser.id}`);
        state.playlists = data.playlists;
        
        playlistsList.innerHTML = '';
        if (state.playlists.length === 0) {
            playlistsList.innerHTML = `
                <p class="text-center text-muted" style="padding: 20px 0;">No playlists found.</p>
                <button class="btn btn-secondary btn-full" onclick="closeAddToPlaylistModal(); openCreatePlaylistModal();">
                    <i data-lucide="plus"></i> Create Playlist
                </button>
            `;
            lucide.createIcons();
            return;
        }
        
        state.playlists.forEach(pl => {
            const btn = document.createElement('button');
            btn.className = 'playlist-option-btn';
            btn.onclick = () => addSongToPlaylist(pl.id, songId);
            btn.innerHTML = `
                <span>${escapeHTML(pl.name)}</span>
                <i data-lucide="plus-circle"></i>
            `;
            playlistsList.appendChild(btn);
        });
        
        lucide.createIcons();
    } catch (err) {
        playlistsList.innerHTML = '<p class="error-text">Failed to fetch playlists</p>';
    }
}

function closeAddToPlaylistModal() {
    document.getElementById('add-to-playlist-modal').classList.add('hidden');
    activeModalTrackId = null;
}

async function addSongToPlaylist(playlistId, songId) {
    try {
        await fetchAPI(`/api/playlists/${playlistId}/songs`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ user_id: state.currentUser.id, song_id: songId })
        });
        
        showToast('Added track to playlist!');
        closeAddToPlaylistModal();
        
        // Reload playlists views if viewing
        if (state.currentSection === 'playlists') {
            loadPlaylistsData();
        }
    } catch (err) {
        showToast(err.message, 'error');
    }
}

// --- Real Audio Player Controller & Web Audio API Analyser ---

function initWebAudio() {
    if (audioCtx) return;
    try {
        audioCtx = new (window.AudioContext || window.webkitAudioContext)();
        analyser = audioCtx.createAnalyser();
        analyser.fftSize = 64; // Nice small bar frequency density
        
        // Create GainNode for volume control
        gainNode = audioCtx.createGain();
        gainNode.gain.setValueAtTime(state.volume / 100, audioCtx.currentTime);
        
        audioSource = audioCtx.createMediaElementSource(audioElement);
        
        // Connect nodes: Source -> Analyser -> Gain -> Destination
        audioSource.connect(analyser);
        analyser.connect(gainNode);
        gainNode.connect(audioCtx.destination);
    } catch (e) {
        console.warn("Web Audio API not supported or blocked (browser autoplay restrictions):", e);
    }
}

async function playTrackDirectly(songId, sourceContext) {
    let tracksSource = [];
    if (sourceContext === 'discover') {
        tracksSource = state.songs;
    } else if (sourceContext === 'recs') {
        tracksSource = state.recommendations;
    } else if (sourceContext === 'playlist') {
        tracksSource = state.currentPlaylistSongs;
    } else {
        tracksSource = [state.playingTrack].filter(Boolean);
    }
    
    const track = tracksSource.find(t => t.id === songId);
    if (!track) {
        try {
            const fullSongsList = await fetchAPI(`/api/songs?user_id=${state.currentUser.id}&limit=1000`);
            const fallbackTrack = fullSongsList.songs.find(s => s.id === songId);
            if (fallbackTrack) {
                playTrack(fallbackTrack, [fallbackTrack]);
            }
        } catch (err) {
            showToast('Track details load failed', 'error');
        }
        return;
    }
    
    playTrack(track, tracksSource);
}

function playTrack(track, queueList) {
    state.playingTrack = track;
    state.playlistQueue = queueList || [track];
    state.currentQueueIndex = state.playlistQueue.findIndex(t => t.id === track.id);
    
    // Clear mock interval fallback if running
    clearInterval(state.playerTimer);

    // Setup Web Audio
    initWebAudio();
    if (audioCtx && audioCtx.state === 'suspended') {
        audioCtx.resume();
    }
    
    // Sync GainNode volume if initialized
    if (gainNode) {
        gainNode.gain.setValueAtTime(state.volume / 100, audioCtx.currentTime);
    }
    
    state.isPlaying = true;
    
    // Set audio properties
    audioElement.src = track.audio_url;
    audioElement.crossOrigin = "anonymous";
    audioElement.volume = state.volume / 100;
    
    updatePlayerUI();
    
    audioElement.play()
        .catch(err => {
            console.warn("Real audio play blocked or failed. Running simulated progress.", err);
            // Fallback playback progress simulator
            state.isPlaying = true;
            updatePlayerUI();
            startMockPlaybackTimer();
        });
    
    drawVisualizerFrame();
}

function startMockPlaybackTimer() {
    clearInterval(state.playerTimer);
    state.playerTimer = setInterval(() => {
        if (!state.isPlaying) return;
        
        state.playerCurrentTime++;
        if (state.playerCurrentTime >= state.playerDuration) {
            state.playerCurrentTime = state.playerDuration;
            clearInterval(state.playerTimer);
            state.isPlaying = false;
            playNextTrack();
        }
        updatePlayerTimeProgress();
    }, 1000);
}

function togglePlayState() {
    if (!state.playingTrack) return;
    
    if (audioElement.src && audioElement.paused) {
        if (audioCtx && audioCtx.state === 'suspended') {
            audioCtx.resume();
        }
        audioElement.play().catch(e => {
            state.isPlaying = true;
            startMockPlaybackTimer();
            updatePlayerUI();
            drawVisualizerFrame();
        });
    } else if (audioElement.src && !audioElement.paused) {
        audioElement.pause();
        clearInterval(state.playerTimer);
    } else {
        // Fallback for simulation
        state.isPlaying = !state.isPlaying;
        if (state.isPlaying) {
            startMockPlaybackTimer();
            drawVisualizerFrame();
        } else {
            clearInterval(state.playerTimer);
        }
        updatePlayerUI();
    }
}

function playNextTrack() {
    if (state.playlistQueue.length === 0 || state.currentQueueIndex === -1) return;
    
    let nextIdx = state.currentQueueIndex + 1;
    if (nextIdx >= state.playlistQueue.length) {
        nextIdx = 0;
    }
    
    playTrack(state.playlistQueue[nextIdx], state.playlistQueue);
}

function playPrevTrack() {
    if (state.playlistQueue.length === 0 || state.currentQueueIndex === -1) return;
    
    let prevIdx = state.currentQueueIndex - 1;
    if (prevIdx < 0) {
        prevIdx = state.playlistQueue.length - 1;
    }
    
    playTrack(state.playlistQueue[prevIdx], state.playlistQueue);
}

function seekPlayer(event) {
    if (!state.playingTrack) return;
    
    const wrapper = event.currentTarget;
    const clickX = event.offsetX;
    const width = wrapper.clientWidth;
    const percentage = clickX / width;
    
    const targetTime = state.playerDuration * percentage;
    
    if (audioElement.src && !isNaN(audioElement.duration)) {
        audioElement.currentTime = targetTime;
    } else {
        state.playerCurrentTime = Math.floor(targetTime);
        updatePlayerTimeProgress();
    }
}

function adjustVolume(val) {
    state.volume = val;
    if (audioElement) {
        audioElement.volume = val / 100;
    }
    if (gainNode) {
        gainNode.gain.setValueAtTime(val / 100, audioCtx.currentTime);
    }
    
    // Update numerical output text
    const volLevelEl = document.getElementById('volume-level');
    if (volLevelEl) {
        volLevelEl.textContent = `${val}%`;
    }

    // Update badge output text in active song details
    const playerTrackVolEl = document.getElementById('player-track-volume');
    if (playerTrackVolEl) {
        playerTrackVolEl.textContent = `Vol: ${val}%`;
    }
    
    const volumeIcon = document.getElementById('volume-icon');
    if (val == 0) {
        volumeIcon.setAttribute('data-lucide', 'volume-x');
    } else if (val < 40) {
        volumeIcon.setAttribute('data-lucide', 'volume');
    } else if (val < 80) {
        volumeIcon.setAttribute('data-lucide', 'volume-1');
    } else {
        volumeIcon.setAttribute('data-lucide', 'volume-2');
    }
    lucide.createIcons();
}

function togglePlayerFavorite() {
    if (!state.playingTrack) return;
    
    const btn = document.getElementById('player-fav-btn');
    btn.classList.toggle('active');
    const isFavorited = btn.classList.contains('active');
    
    rateSong(state.playingTrack.id, isFavorited ? 5 : 3);
}

function updatePlayerUI() {
    const playIcon = document.getElementById('player-play-icon');
    
    if (!state.playingTrack) {
        document.getElementById('player-track-title').textContent = 'Not Playing';
        document.getElementById('player-track-artist').textContent = 'Select a track to start';
        document.getElementById('player-current-time').textContent = '0:00';
        document.getElementById('player-total-time').textContent = '0:00';
        document.getElementById('player-progress-fill').style.width = '0%';
        playIcon.setAttribute('data-lucide', 'play');
        
        const favBtn = document.getElementById('player-fav-btn');
        if (favBtn) {
            favBtn.classList.remove('active');
            favBtn.style.display = 'block';
        }
        
        const playerTrackVolEl = document.getElementById('player-track-volume');
        if (playerTrackVolEl) {
            playerTrackVolEl.style.display = 'none';
        }
        
        const playerCover = document.getElementById('player-cover');
        if (playerCover) {
            playerCover.innerHTML = `<i data-lucide="music-4"></i>`;
        }
        
        lucide.createIcons();
        return;
    }
    
    document.getElementById('player-track-title').textContent = state.playingTrack.title;
    document.getElementById('player-track-artist').textContent = state.playingTrack.artist;
    
    const playerTrackVolEl = document.getElementById('player-track-volume');
    if (playerTrackVolEl) {
        playerTrackVolEl.textContent = `Vol: ${state.volume}%`;
        playerTrackVolEl.style.display = 'inline-block';
    }
    
    // Update player cover artwork dynamically
    const playerCover = document.getElementById('player-cover');
    if (playerCover) {
        if (state.playingTrack.cover_url) {
            playerCover.innerHTML = `<img src="${state.playingTrack.cover_url}" alt="Cover Artwork" style="width: 100%; height: 100%; object-fit: cover; border-radius: 6px;">`;
        } else {
            playerCover.innerHTML = `<i data-lucide="music-4"></i>`;
        }
    }
    
    document.getElementById('player-total-time').textContent = formatSeconds(state.playerDuration);
    
    const favBtn = document.getElementById('player-fav-btn');
    if (favBtn) {
        if (state.playingTrack.is_external) {
            favBtn.style.display = 'none';
        } else {
            favBtn.style.display = 'block';
            const isHighRating = state.playingTrack.user_rating >= 4;
            if (isHighRating) {
                favBtn.classList.add('active');
            } else {
                favBtn.classList.remove('active');
            }
        }
    }

    if (state.isPlaying) {
        playIcon.setAttribute('data-lucide', 'pause');
    } else {
        playIcon.setAttribute('data-lucide', 'play');
    }
    
    updatePlayerTimeProgress();
    lucide.createIcons();
}

function updatePlayerTimeProgress() {
    const curTimeStr = formatSeconds(state.playerCurrentTime);
    document.getElementById('player-current-time').textContent = curTimeStr;
    
    const percentage = (state.playerCurrentTime / state.playerDuration) * 100;
    document.getElementById('player-progress-fill').style.width = `${percentage}%`;
}

function initCanvasVisualizer() {
    canvas = document.getElementById('visualizer-canvas');
    ctx = canvas.getContext('2d');
}

function drawVisualizerFrame() {
    if (!ctx) return;
    
    const width = canvas.width;
    const height = canvas.height;
    ctx.clearRect(0, 0, width, height);
    
    let allZeros = true;
    let dataArray;
    
    if (analyser) {
        const bufferLength = analyser.frequencyBinCount;
        dataArray = new Uint8Array(bufferLength);
        analyser.getByteFrequencyData(dataArray);
        for (let i = 0; i < bufferLength; i++) {
            if (dataArray[i] > 0) {
                allZeros = false;
                break;
            }
        }
    }
    
    if (state.isPlaying && !allZeros) {
        // Draw real Web Audio frequency bars!
        const bufferLength = analyser.frequencyBinCount;
        const barWidth = (width / bufferLength) * 1.5;
        let x = 0;
        
        for (let i = 0; i < bufferLength; i++) {
            const val = dataArray[i];
            const barHeight = (val / 255) * height * 0.95;
            
            const grad = ctx.createLinearGradient(0, height, 0, height - barHeight);
            grad.addColorStop(0, 'rgba(139, 92, 246, 0.8)'); // Purple
            grad.addColorStop(0.5, 'rgba(6, 182, 212, 0.8)'); // Cyan
            grad.addColorStop(1, 'rgba(236, 72, 153, 0.8)'); // Pink
            
            ctx.fillStyle = grad;
            ctx.fillRect(x, height - barHeight, barWidth - 2, barHeight);
            x += barWidth;
        }
        animationFrameId = requestAnimationFrame(drawVisualizerFrame);
    } else if (state.isPlaying) {
        // Fallback to simulated sine wave
        const waveCount = 3;
        const speed = 0.08;
        const time = Date.now() * speed;
        
        for (let w = 0; w < waveCount; w++) {
            ctx.beginPath();
            
            const phase = w * (Math.PI / 3);
            const amplitude = (10 - w * 2.5) * (state.volume / 100);
            const frequency = 0.08 + w * 0.02;
            
            ctx.moveTo(0, height / 2);
            for (let x = 0; x < width; x++) {
                const y = height / 2 + Math.sin(x * frequency + time + phase) * amplitude;
                ctx.lineTo(x, y);
            }
            
            if (w === 0) {
                ctx.strokeStyle = 'rgba(139, 92, 246, 0.7)';
                ctx.lineWidth = 2;
            } else if (w === 1) {
                ctx.strokeStyle = 'rgba(6, 182, 212, 0.5)';
                ctx.lineWidth = 1.5;
            } else {
                ctx.strokeStyle = 'rgba(236, 72, 153, 0.3)';
                ctx.lineWidth = 1;
            }
            ctx.stroke();
        }
        animationFrameId = requestAnimationFrame(drawVisualizerFrame);
    } else {
        // Draw flat line
        ctx.beginPath();
        ctx.moveTo(0, height / 2);
        ctx.lineTo(width, height / 2);
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
        ctx.lineWidth = 1.5;
        ctx.stroke();
        cancelAnimationFrame(animationFrameId);
    }
}

// --- Simulated Google OAuth Flow ---
function openGoogleModal() {
    document.getElementById('google-modal').classList.remove('hidden');
}

function closeGoogleModal() {
    document.getElementById('google-modal').classList.add('hidden');
}

async function selectMockGoogleAccount(name, email, googleId) {
    closeGoogleModal();
    try {
        const data = await fetchAPI('/api/auth/google', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                google_id: googleId,
                username: name.replace(/\s+/g, '_').toLowerCase(),
                email: email
            })
        });
        
        state.currentUser = { id: data.id, username: data.username };
        localStorage.setItem('beatstream_user', JSON.stringify(state.currentUser));
        showToast(`Signed in with Google as ${data.username}!`);
        showApp();
    } catch (err) {
        console.error(err);
        showToast('Google Sign-in failed: ' + err.message, 'error');
    }
}

// --- Auxiliary Helpers ---
function formatSeconds(seconds) {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
}

function escapeHTML(str) {
    if (!str) return '';
    return str.toString()
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}

function escapeQuote(str) {
    if (!str) return '';
    return str.replace(/'/g, "\\'");
}

function escapeQuoteDouble(str) {
    if (!str) return '';
    return str.replace(/"/g, '\\"');
}

// Renders simple song lists for dashboard
function renderSongList(containerId, list, type) {
    const container = document.getElementById(containerId);
    container.innerHTML = '';
    
    if (list.length === 0) {
        container.innerHTML = `<p class="loading-placeholder" style="padding: 20px 0;">No songs available.</p>`;
        return;
    }
    
    list.forEach(song => {
        const item = document.createElement('div');
        item.className = 'song-list-item';
        
        let rightHTML = '';
        if (type === 'rec') {
            rightHTML = `
                <div class="song-item-meta">
                    <span class="song-item-score-badge">${song.match_score}% match</span>
                    <button class="song-action-btn" onclick="playTrackDirectly(${song.id}, 'recs')" title="Play">
                        <i data-lucide="play-circle" style="color: var(--secondary); width: 18px; height: 18px;"></i>
                    </button>
                </div>
            `;
        } else if (type === 'rating') {
            rightHTML = `
                <div class="song-item-meta">
                    <span class="song-item-rating">
                        <i data-lucide="star"></i>
                        <span>${song.rating}</span>
                    </span>
                    <button class="song-action-btn" onclick="playTrackDirectly(${song.id}, 'discover')" title="Play">
                        <i data-lucide="play-circle" style="color: var(--secondary); width: 18px; height: 18px;"></i>
                    </button>
                </div>
            `;
        }
        
        item.innerHTML = `
            <div class="song-item-info">
                <div class="song-item-cover"><i data-lucide="music-4"></i></div>
                <div class="song-item-text">
                    <span class="title">${escapeHTML(song.title)}</span>
                    <span class="artist">${escapeHTML(song.artist)}</span>
                </div>
            </div>
            ${rightHTML}
        `;
        container.appendChild(item);
    });
    
    lucide.createIcons();
}

// Toast Notifications System
function showToast(message, type = 'success') {
    // Clear old toast
    const oldToast = document.querySelector('.toast-msg');
    if (oldToast) oldToast.remove();
    
    const toast = document.createElement('div');
    toast.className = `toast-msg glass-panel ${type}`;
    
    let icon = 'check-circle';
    if (type === 'error') icon = 'alert-circle';
    if (type === 'info') icon = 'info';
    
    toast.innerHTML = `
        <i data-lucide="${icon}"></i>
        <span>${escapeHTML(message)}</span>
    `;
    
    document.body.appendChild(toast);
    lucide.createIcons();
    
    setTimeout(() => {
        toast.style.animation = 'fade-out 0.35s ease forwards';
        setTimeout(() => toast.remove(), 400);
    }, 3500);
}

function unimplementedAlert() {
    showToast("This control action is simulated for audio playback.", "info");
}

// --- Online Music Search (iTunes API Explorer) ---

function handleAPISearch(event) {
    if (event.key === 'Enter') {
        performAPISearch();
    }
}

async function performAPISearch() {
    const inputEl = document.getElementById('api-search-input');
    const query = inputEl.value.trim();
    const resultsContainer = document.getElementById('api-search-results');
    
    if (!query) {
        showToast("Please enter a search term first", "info");
        return;
    }
    
    // Show loading spinner/placeholder matching design guidelines
    resultsContainer.innerHTML = `
        <div style="grid-column: 1 / -1; display: flex; flex-direction: column; align-items: center; justify-content: center; height: 300px; color: var(--text-muted);">
            <div class="visual-bars" style="margin-bottom: 20px;">
                <span style="background: var(--primary)"></span>
                <span style="background: var(--secondary)"></span>
                <span style="background: var(--accent-pink)"></span>
                <span style="background: var(--primary)"></span>
                <span style="background: var(--secondary)"></span>
            </div>
            <h3>Searching Online Catalog...</h3>
            <p style="margin-top: 4px; font-size: 0.9rem;">Fetching the latest search results from iTunes library</p>
        </div>
    `;
    
    try {
        const data = await fetchAPI(`/api/external/search?q=${encodeURIComponent(query)}`);
        state.apiSearchResults = data.tracks;
        
        resultsContainer.innerHTML = '';
        
        if (state.apiSearchResults.length === 0) {
            resultsContainer.innerHTML = `
                <div style="grid-column: 1 / -1; display: flex; flex-direction: column; align-items: center; justify-content: center; height: 300px; color: var(--text-muted); text-align: center;">
                    <i data-lucide="alert-circle" style="width: 48px; height: 48px; margin-bottom: 12px; opacity: 0.5;"></i>
                    <h3>No Online Tracks Found</h3>
                    <p style="max-width: 400px; margin-top: 4px; font-size: 0.9rem;">We couldn't find any songs matching "${escapeHTML(query)}". Try checking spelling or another track name.</p>
                </div>
            `;
            lucide.createIcons();
            return;
        }
        
        state.apiSearchResults.forEach(track => {
            const card = document.createElement('div');
            card.className = 'rec-card glass-panel';
            card.style.display = 'flex';
            card.style.flexDirection = 'column';
            card.style.justifyContent = 'space-between';
            card.style.padding = '16px';
            card.style.borderRadius = 'var(--border-radius-md)';
            card.style.height = '100%';
            
            // Image cover
            const coverImg = track.cover_url 
                ? `<img src="${track.cover_url}" alt="${escapeHTML(track.title)}" style="width: 60px; height: 60px; border-radius: var(--border-radius-sm); object-fit: cover; box-shadow: 0 4px 10px rgba(0,0,0,0.3); border: 1px solid var(--border-glass);">`
                : `<div class="song-item-cover" style="width: 60px; height: 60px; border-radius: var(--border-radius-sm);"><i data-lucide="music-4"></i></div>`;
            
            card.innerHTML = `
                <div style="display: flex; gap: 12px; align-items: center; margin-bottom: 12px;">
                    ${coverImg}
                    <div style="display: flex; flex-direction: column; overflow: hidden; flex: 1;">
                        <h3 style="font-size: 0.95rem; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: var(--text-primary);" title="${escapeHTML(track.title)}">${escapeHTML(track.title)}</h3>
                        <span style="font-size: 0.8rem; color: var(--text-secondary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; margin-top: 2px;">${escapeHTML(track.artist)}</span>
                        <span style="font-size: 0.7rem; color: var(--text-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; margin-top: 1px;">${escapeHTML(track.album)}</span>
                    </div>
                </div>
                
                <div style="display: flex; justify-content: space-between; align-items: center; border-top: 1px solid var(--border-glass); padding-top: 10px; margin-top: auto;">
                    <span class="song-genre-badge" style="font-size: 0.7rem; padding: 2px 8px;">${escapeHTML(track.genre)}</span>
                    <div style="display: flex; gap: 8px; align-items: center;">
                        <button class="song-action-btn" onclick="playOnlineTrack('${track.id}')" title="Play Preview">
                            <i data-lucide="play-circle" style="color: var(--secondary); width: 22px; height: 22px;"></i>
                        </button>
                        <button class="song-action-btn" id="import-btn-${track.id}" onclick="importOnlineTrack('${track.id}')" title="Import to Catalog" style="color: var(--primary);">
                            <i data-lucide="download"></i>
                        </button>
                    </div>
                </div>
            `;
            resultsContainer.appendChild(card);
        });
        
        lucide.createIcons();
    } catch (err) {
        console.error(err);
        resultsContainer.innerHTML = `
            <div style="grid-column: 1 / -1; display: flex; flex-direction: column; align-items: center; justify-content: center; height: 300px; color: var(--text-danger); text-align: center;">
                <i data-lucide="alert-circle" style="width: 48px; height: 48px; margin-bottom: 12px;"></i>
                <h3>API Search Failed</h3>
                <p style="max-width: 400px; margin-top: 4px; font-size: 0.9rem;">${escapeHTML(err.message)}</p>
            </div>
        `;
        lucide.createIcons();
    }
}

function playOnlineTrack(trackId) {
    const track = state.apiSearchResults.find(t => t.id === trackId);
    if (track) {
        playTrack(track, state.apiSearchResults);
        showToast(`Streaming preview: ${track.title}`);
    }
}

async function importOnlineTrack(trackId) {
    const track = state.apiSearchResults.find(t => t.id === trackId);
    if (!track) return;
    
    const importBtn = document.getElementById(`import-btn-${trackId}`);
    if (importBtn) {
        importBtn.disabled = true;
        importBtn.innerHTML = `<i data-lucide="loader-2" class="spin"></i>`;
        lucide.createIcons();
    }
    
    try {
        const payload = {
            title: track.title,
            artist: track.artist,
            album: track.album,
            genre: track.genre,
            release_year: track.release_year,
            duration: track.duration,
            audio_url: track.audio_url,
            cover_url: track.cover_url
        };
        
        const res = await fetchAPI('/api/songs/import', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });
        
        showToast(`Imported "${track.title}" to local catalog!`);
        
        if (importBtn) {
            importBtn.innerHTML = `<i data-lucide="check" style="color: var(--text-success);"></i>`;
            importBtn.title = "Imported to Catalog";
            lucide.createIcons();
        }
    } catch (err) {
        console.error(err);
        showToast("Import failed: " + err.message, "error");
        if (importBtn) {
            importBtn.disabled = false;
            importBtn.innerHTML = `<i data-lucide="download"></i>`;
            lucide.createIcons();
        }
    }
}

// --- Sidebar Online Music Search Widget Logic ---

function handleSidebarSearch(event) {
    if (event.key === 'Enter') {
        performSidebarSearch();
    }
}

async function performSidebarSearch() {
    const inputEl = document.getElementById('sidebar-api-search');
    const query = inputEl.value.trim();
    const resultsContainer = document.getElementById('sidebar-search-results');
    
    if (!query) {
        showToast("Please enter a search term", "info");
        return;
    }
    
    resultsContainer.innerHTML = `
        <div style="display: flex; justify-content: center; padding: 15px 0;">
            <i data-lucide="loader-2" class="spin" style="color: var(--secondary); width: 18px; height: 18px;"></i>
        </div>
    `;
    lucide.createIcons();
    
    try {
        const data = await fetchAPI(`/api/external/search?q=${encodeURIComponent(query)}`);
        state.apiSearchResults = data.tracks;
        
        resultsContainer.innerHTML = '';
        
        if (state.apiSearchResults.length === 0) {
            resultsContainer.innerHTML = `
                <span class="widget-placeholder">No tracks found.</span>
            `;
            return;
        }
        
        state.apiSearchResults.forEach(track => {
            const item = document.createElement('div');
            item.className = 'widget-item';
            item.onclick = () => playOnlineTrack(track.id);
            
            const coverHTML = track.cover_url
                ? `<img src="${track.cover_url}" alt="Cover">`
                : `<div class="widget-cover-placeholder"><i data-lucide="music-4"></i></div>`;
            
            item.innerHTML = `
                ${coverHTML}
                <div class="item-info">
                    <span class="title" title="${escapeHTML(track.title)}">${escapeHTML(track.title)}</span>
                    <span class="artist" title="${escapeHTML(track.artist)}">${escapeHTML(track.artist)}</span>
                </div>
                <div class="play-btn">
                    <i data-lucide="play-circle"></i>
                </div>
            `;
            resultsContainer.appendChild(item);
        });
        
        lucide.createIcons();
    } catch (err) {
        console.error(err);
        resultsContainer.innerHTML = `
            <span class="widget-placeholder" style="color: var(--text-danger);">Search failed.</span>
        `;
    }
}
