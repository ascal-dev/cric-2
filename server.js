const http = require('http');
const https = require('https');
const url = require('url');
const fs = require('fs');

// GitHub API URL
const API_URL = 'https://raw.githubusercontent.com/jitendra-unatti/fancode/main/data/fancode.json';

// In-memory cache for matches and stream base URLs
let cachedData = null;
let cacheTimestamp = null;
const CACHE_TTL = 30000; // 30 seconds
const VALIDATION_TIMEOUT = 10000; // 10 seconds
const streamBaseUrls = new Map(); // Cache for stream base URLs per match_id

const server = http.createServer(async (req, res) => {
  const parsedUrl = url.parse(req.url, true);

  // CORS headers
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    res.writeHead(200);
    res.end();
    return;
  }

  if (parsedUrl.pathname === '/' && req.method === 'GET') {
    try {
      const htmlContent = fs.readFileSync('main.html', 'utf8');
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end(htmlContent);
    } catch (err) {
      console.error('Error loading main.html:', err);
      res.writeHead(500, { 'Content-Type': 'text/plain' });
      res.end('Error loading main.html');
    }
    return;
  }

  if (parsedUrl.pathname === '/player.html' && req.method === 'GET') {
    try {
      const htmlContent = fs.readFileSync('player.html', 'utf8');
      res.writeHead(200, { 
        'Content-Type': 'text/html',
        'Cache-Control': 'max-age=3600' // Cache for 1 hour
      });
      res.end(htmlContent);
    } catch (err) {
      console.error('Error loading player.html:', err);
      res.writeHead(500, { 'Content-Type': 'text/plain' });
      res.end('Error loading player.html');
    }
    return;
  }

  if (parsedUrl.pathname === '/api/matches' && req.method === 'GET') {
    try {
      const now = Date.now();
      if (cachedData && cacheTimestamp && (now - cacheTimestamp) < CACHE_TTL) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(cachedData));
        return;
      }

      const data = await new Promise((resolve, reject) => {
        const req = https.get(API_URL, { timeout: 5000 }, (apiRes) => {
          let rawData = '';
          apiRes.on('data', (chunk) => (rawData += chunk));
          apiRes.on('end', () => {
            try {
              const json = JSON.parse(rawData);
              resolve(json);
            } catch (e) {
              reject(new Error('Invalid JSON: ' + e.message));
            }
          });
        });
        req.on('error', (e) => reject(new Error('Network error: ' + e.message)));
        req.on('timeout', () => req.destroy(new Error('Request timed out')));
      });

      // Process matches
      const processedMatches = (data.matches || []).map(match => ({
        ...match,
        teams: match.teams || [],
        streams: {
          adfree_stream: match.adfree_stream,
          dai_stream: match.dai_stream,
          Primary_Playback_URL: match.STREAMING_CDN?.Primary_Playback_URL,
          fancode_cdn: match.STREAMING_CDN?.fancode_cdn,
          dai_google_cdn: match.STREAMING_CDN?.dai_google_cdn,
          cloudfront_cdn: match.STREAMING_CDN?.cloudfront_cdn,
          sony_cdn: match.STREAMING_CDN?.sony_cdn,
          hindi_stream: match.STREAMING_CDN?.hindi_stream
        }
      }));

      // Log stream URLs for debugging
      console.log('Processed Streams:', processedMatches.map(m => ({
        match_id: m.match_id,
        streams: m.streams
      })));

      const liveMatches = processedMatches.filter(m => m.status === 'LIVE');
      const upcomingMatches = processedMatches.filter(m => m.status === 'NOT_STARTED');
      const completedMatches = processedMatches.filter(m => m.status === 'COMPLETED');

      const responseData = {
        ...data,
        matches: processedMatches,
        categories: [...new Set(processedMatches.map(m => m.category))],
        live_matches: liveMatches.length,
        upcoming_matches: upcomingMatches.length,
        total_matches: data.matches.length || processedMatches.length
      };

      cachedData = responseData;
      cacheTimestamp = now;

      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(responseData));
    } catch (error) {
      console.error('API Error:', error.message);
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Failed to fetch matches: ' + error.message }));
    }
    return;
  }

  if (parsedUrl.pathname.startsWith('/api/matches/') && req.method === 'GET') {
    try {
      const matchId = parsedUrl.pathname.split('/').pop();
      const now = Date.now();

      if (!cachedData || !cacheTimestamp || (now - cacheTimestamp) >= CACHE_TTL) {
        const data = await new Promise((resolve, reject) => {
          const req = https.get(API_URL, { timeout: 5000 }, (apiRes) => {
            let rawData = '';
            apiRes.on('data', (chunk) => (rawData += chunk));
            apiRes.on('end', () => {
              try {
                const json = JSON.parse(rawData);
                resolve(json);
              } catch (e) {
                reject(new Error('Invalid JSON: ' + e.message));
              }
            });
          });
          req.on('error', (e) => reject(new Error('Network error: ' + e.message)));
          req.on('timeout', () => req.destroy(new Error('Request timed out')));
        });

        cachedData = {
          ...data,
          matches: (data.matches || []).map(match => ({
            ...match,
            teams: match.teams || [],
            streams: {
              adfree_stream: match.adfree_stream,
              dai_stream: match.dai_stream,
              Primary_Playback_URL: match.STREAMING_CDN?.Primary_Playback_URL,
              fancode_cdn: match.STREAMING_CDN?.fancode_cdn,
              dai_google_cdn: match.STREAMING_CDN?.dai_google_cdn,
              cloudfront_cdn: match.STREAMING_CDN?.cloudfront_cdn,
              sony_cdn: match.STREAMING_CDN?.sony_cdn,
              hindi_stream: match.STREAMING_CDN?.hindi_stream
            }
          })),
          categories: [...new Set(data.matches.map(m => m.category))],
          live_matches: data.matches.filter(m => m.status === 'LIVE').length,
          upcoming_matches: data.matches.filter(m => m.status === 'NOT_STARTED').length,
          total_matches: data.matches.length
        };
        cacheTimestamp = now;
      }

      const match = cachedData.matches.find(m => m.match_id == matchId);

      if (!match) {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Match not found' }));
        return;
      }

      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(match));
    } catch (error) {
      console.error('API Error:', error.message);
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Failed to fetch match: ' + error.message }));
    }
    return;
  }

  if (parsedUrl.pathname.startsWith('/api/stream/') && req.method === 'GET') {
  try {
    const matchId = parsedUrl.pathname.split('/').pop();
    const cdnType = parsedUrl.query.cdn || 'adfree_stream';
    console.log(`Fetching stream for match_id=${matchId}, cdn=${cdnType}`);

    // Check if this is a child playlist or segment (e.g., 240p.m3u8 or .ts)
    if (matchId.includes('.m3u8') || matchId.includes('.ts')) {
      const pathParts = parsedUrl.pathname.split('/');
      const baseMatchId = pathParts[pathParts.length - 2]; // parent match_id
      const segmentPath = matchId; // e.g., 240p.m3u8 or segment.ts

      const baseUrl = streamBaseUrls.get(baseMatchId);
      if (!baseUrl) {
        console.error(`No base URL found for baseMatchId=${baseMatchId}`);
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Stream base URL not found for this match' }));
        return;
      }

      const segmentUrl = `${baseUrl}${segmentPath}`;
      console.log(`Proxying segment request: ${segmentUrl}`);

      const segmentReq = https.get(segmentUrl, {
        timeout: VALIDATION_TIMEOUT,
        headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' }
      }, (segmentRes) => {
        if (segmentRes.statusCode >= 200 && segmentRes.statusCode < 300) {
          res.writeHead(segmentRes.statusCode, {
            'Content-Type': segmentRes.headers['content-type'] || 'application/vnd.apple.mpegurl'
          });
          segmentRes.pipe(res);
        } else {
          console.error(`Segment request failed: ${segmentUrl}, status ${segmentRes.statusCode}`);
          res.writeHead(segmentRes.statusCode, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: `Failed to fetch segment` }));
        }
      });

      segmentReq.on('error', (e) => {
        console.error(`Segment Request Error for ${segmentUrl}:`, e.message);
        if (!res.headersSent) {
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: `Failed to fetch segment: ${e.message}` }));
        }
      });

      segmentReq.end();
      return;
    }

    // Master playlist
    const match = cachedData?.matches.find(m => m.match_id == matchId);
    if (!match) {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Match not found' }));
      return;
    }

    const streamUrl = match.streams[cdnType];
    if (!streamUrl || !streamUrl.includes('.m3u8')) {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Invalid or missing stream URL' }));
      return;
    }

    console.log(`Validating stream: ${streamUrl}`);
    https.get(streamUrl, {
      timeout: VALIDATION_TIMEOUT,
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' }
    }, (streamRes) => {
      if (streamRes.statusCode >= 200 && streamRes.statusCode < 300) {
        let rawData = '';
        streamRes.on('data', (chunk) => rawData += chunk);
        streamRes.on('end', () => {
          const baseUrl = streamUrl.substring(0, streamUrl.lastIndexOf('/') + 1);
          streamBaseUrls.set(matchId, baseUrl);
          console.log(`Stored base URL for ${matchId}: ${baseUrl}`);

          let playlist = rawData.toString();

          // 🔑 Rewrite child playlists & segments to proxy paths
          playlist = playlist.replace(/(\S+\.m3u8)/g, `/api/stream/${matchId}/$1`);
          playlist = playlist.replace(/(\S+\.ts)/g, `/api/stream/${matchId}/$1`);

          res.writeHead(200, { 'Content-Type': 'application/vnd.apple.mpegurl' });
          res.end(playlist);
        });
      } else {
        console.error(`Stream request failed: ${streamUrl}, status ${streamRes.statusCode}`);
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: `Stream URL not accessible` }));
      }
    }).on('error', (e) => {
      console.error(`Stream request error:`, e.message);
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: `Failed to fetch stream: ${e.message}` }));
    });

  } catch (error) {
    console.error('Stream Endpoint Error:', error.message);
    if (!res.headersSent) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Failed to fetch stream: ' + error.message }));
    }
  }
  return;
}


  res.writeHead(404, { 'Content-Type': 'text/plain' });
  res.end('Not Found');
});

server.listen(3000, '0.0.0.0', () => {
  console.log('Server running on http://localhost:3000');
  console.log('Access the app at http://localhost:3000');
});