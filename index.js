const { addonBuilder, serveHTTP } = require('stremio-addon-sdk');
const axios = require('axios');

// 🔑 TA CLÉ API TMDB - remplace par la tienne
const TMDB_API_KEY = process.env.TMDB_API_KEY || '9995e0eedaf55289eb439c1dbad5ad2a';

const TMDB_BASE = 'https://api.themoviedb.org/3';

const manifest = {
    id: 'com.lucas.letterboxd-roulette',
    version: '2.0.0',
    name: 'Roulette Cinéma FR',
    description: 'Découvre 10 films au hasard, change de catégorie pour rafraîchir',
    types: ['movie'],
    catalogs: [
        {
            type: 'movie',
            id: 'roulette',
            name: '🎲 Roulette Cinéma',
            extra: [
                {
                    name: 'genre',
                    options: [
                        '🎲 Au hasard',
                        '💥 Action',
                        '😂 Comédie',
                        '🎭 Drame',
                        '🔪 Thriller',
                        '🚀 Science-Fiction',
                        '👻 Horreur',
                        '💘 Romance',
                        '🗺️ Aventure',
                        '🕵️ Crime',
                        '🎨 Animation',
                        '🎪 Fantastique'
                    ],
                    isRequired: false
                }
            ]
        }
    ],
    resources: ['catalog'],
    idPrefixes: ['tt']
};

// Mapping genre français → ID TMDB
const GENRE_MAP = {
    '💥 Action': 28,
    '😂 Comédie': 35,
    '🎭 Drame': 18,
    '🔪 Thriller': 53,
    '🚀 Science-Fiction': 878,
    '👻 Horreur': 27,
    '💘 Romance': 10749,
    '🗺️ Aventure': 12,
    '🕵️ Crime': 80,
    '🎨 Animation': 16,
    '🎪 Fantastique': 14
};

// Récupère un lot de films depuis TMDB
async function fetchTMDBMovies(genreId = null) {
    // Page aléatoire entre 1 et 50 → 1000 films de profondeur
    const randomPage = Math.floor(Math.random() * 50) + 1;
    
    const params = {
        api_key: TMDB_API_KEY,
        language: 'fr-FR',
        sort_by: 'popularity.desc',
        page: randomPage,
        'vote_count.gte': 100, // au moins 100 votes (filtre les films obscurs/inconnus)
        'vote_average.gte': 6.0 // note minimale décente
    };
    
    if (genreId) {
        params.with_genres = genreId;
    }
    
    const response = await axios.get(`${TMDB_BASE}/discover/movie`, { params });
    return response.data.results;
}

// Convertit un film TMDB → ID IMDB (nécessaire pour Stremio)
async function getImdbId(tmdbId) {
    try {
        const response = await axios.get(`${TMDB_BASE}/movie/${tmdbId}/external_ids`, {
            params: { api_key: TMDB_API_KEY }
        });
        return response.data.imdb_id;
    } catch (err) {
        return null;
    }
}

// Mélange un tableau (Fisher-Yates)
function shuffle(array) {
    return [...array].sort(() => Math.random() - 0.5);
}

const builder = new addonBuilder(manifest);

builder.defineCatalogHandler(async ({ type, id, extra }) => {
    console.log(`Catalogue : type=${type}, id=${id}, extra=`, extra);
    
    const selectedGenre = extra?.genre;
    const genreId = selectedGenre ? GENRE_MAP[selectedGenre] : null;
    
    try {
        // Récupère 20 films TMDB, on en gardera 10
        const tmdbMovies = await fetchTMDBMovies(genreId);
        
        // Mélange et prend 10
        const selected = shuffle(tmdbMovies).slice(0, 10);
        
        // Récupère les IDs IMDB en parallèle
        const metas = await Promise.all(
            selected.map(async (movie) => {
                const imdbId = await getImdbId(movie.id);
                if (!imdbId) return null;
                
                return {
                    id: imdbId,
                    type: 'movie',
                    name: movie.title,
                    poster: movie.poster_path 
                        ? `https://image.tmdb.org/t/p/w500${movie.poster_path}` 
                        : null,
                    description: movie.overview,
                    releaseInfo: movie.release_date?.substring(0, 4),
                    imdbRating: movie.vote_average?.toFixed(1)
                };
            })
        );
        
        // Filtre les films sans IMDB ID
        return { metas: metas.filter(m => m !== null) };
    } catch (err) {
        console.error('Erreur TMDB :', err.message);
        return { metas: [] };
    }
});

const { getRouter } = require('stremio-addon-sdk');
const express = require('express');

const addonInterface = builder.getInterface();
const router = getRouter(addonInterface);

if (process.env.VERCEL) {
    // Mode Vercel : on monte le router dans une app Express
    const app = express();
    app.use(router);
    module.exports = app;
} else {
    // Mode local : serveur HTTP classique
    serveHTTP(addonInterface, { port: 3000 });
    console.log('🎬 Roulette Cinéma lancée sur http://127.0.0.1:3000/manifest.json');
}