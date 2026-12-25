import { HttpError, badRequest, notFound } from '../errors.js';

const API = 'https://www.googleapis.com/youtube/v3';
const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const REAL_PLAYLIST = /^(PL|UU|OL|FL)[A-Za-z0-9_-]{10,}$/;
const HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtube-nocookie.com', 'www.youtube-nocookie.com', 'youtu.be']);

export const thumbnailFor = (id) => `https://i.ytimg.com/vi/${id}/mqdefault.jpg`;

/** Returns { type: 'video' | 'playlist', id } or throws a 400. */
export function parseYoutubeUrl(input) {
  let url;
  try {
    url = new URL(String(input).trim());
  } catch {
    throw badRequest('That does not look like a link. Paste a YouTube video or playlist link.');
  }
  if (!['http:', 'https:'].includes(url.protocol) || !HOSTS.has(url.hostname.toLowerCase())) {
    throw badRequest('Only YouTube links are supported.');
  }

  const list = url.searchParams.get('list');
  const v = url.searchParams.get('v');
  const parts = url.pathname.split('/').filter(Boolean);

  if (url.hostname.toLowerCase() === 'youtu.be') {
    if (list && REAL_PLAYLIST.test(list)) return { type: 'playlist', id: list };
    if (VIDEO_ID.test(parts[0] ?? '')) return { type: 'video', id: parts[0] };
  }
  if (parts[0] === 'playlist' && list) {
    if (REAL_PLAYLIST.test(list)) return { type: 'playlist', id: list };
    throw badRequest('That playlist cannot be imported (auto-generated mixes are not supported).');
  }
  if (list && REAL_PLAYLIST.test(list)) return { type: 'playlist', id: list };
  if (v && VIDEO_ID.test(v)) return { type: 'video', id: v };
  if (['embed', 'shorts', 'live', 'v'].includes(parts[0]) && VIDEO_ID.test(parts[1] ?? '')) return { type: 'video', id: parts[1] };

  throw badRequest('Could not find a video or playlist in that link.');
}

/** "PT1H2M3S" -> seconds. Live streams ("P0D") give 0. */
export function parseIsoDuration(iso) {
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(iso ?? '');
  if (!m) return 0;
  const [, d = 0, h = 0, min = 0, s = 0] = m;
  return Number(d) * 86400 + Number(h) * 3600 + Number(min) * 60 + Number(s);
}

/**
 * Fetches video metadata from YouTube.
 * With YOUTUBE_API_KEY: full support (videos and playlists, durations).
 * Without it: single videos only, through the public oEmbed endpoint (duration is filled in when the video is first played).
 */
export function createYoutubeService({ apiKey, maxPlaylistVideos = 200, fetchImpl = fetch } = {}) {
  async function getJson(url, { allow404 = false } = {}) {
    let res;
    try {
      res = await fetchImpl(url, { signal: AbortSignal.timeout(10_000), headers: { Accept: 'application/json' } });
    } catch {
      throw new HttpError(502, 'Could not reach YouTube. Please try again.', 'youtube_unreachable');
    }
    if (res.ok) return res.json();
    if (allow404 && (res.status === 404 || res.status === 401 || res.status === 400)) return null;
    let reason = '';
    try {
      reason = (await res.json())?.error?.errors?.[0]?.reason ?? '';
    } catch {
      /* ignore */
    }
    if (reason === 'quotaExceeded' || reason === 'rateLimitExceeded') {
      throw new HttpError(502, 'YouTube API quota exceeded. Please try again later.', 'youtube_quota');
    }
    if (res.status === 404 || reason === 'playlistNotFound' || reason === 'videoNotFound') throw notFound('Playlist or video not found, or it is private.');
    throw new HttpError(502, 'YouTube rejected the request. Check that YOUTUBE_API_KEY is valid.', 'youtube_error');
  }

  async function videosByIds(ids) {
    const found = new Map();
    for (let i = 0; i < ids.length; i += 50) {
      const chunk = ids.slice(i, i + 50);
      const data = await getJson(`${API}/videos?part=snippet,contentDetails,status&id=${chunk.join(',')}&maxResults=50&key=${apiKey}`);
      for (const item of data.items ?? []) {
        const durationSec = parseIsoDuration(item.contentDetails?.duration);
        const isLive = item.snippet?.liveBroadcastContent && item.snippet.liveBroadcastContent !== 'none';
        found.set(item.id, {
          youtubeId: item.id,
          title: item.snippet?.title ?? 'Untitled video',
          channel: item.snippet?.channelTitle ?? '',
          durationSec,
          thumbnailUrl: thumbnailFor(item.id),
          playable: item.status?.embeddable !== false && !isLive && durationSec > 0,
        });
      }
    }
    return found;
  }

  async function playlistVideoIds(playlistId) {
    const ids = [];
    let pageToken = '';
    let truncated = false;
    do {
      const data = await getJson(
        `${API}/playlistItems?part=contentDetails,status&playlistId=${encodeURIComponent(playlistId)}&maxResults=50${pageToken ? `&pageToken=${pageToken}` : ''}&key=${apiKey}`,
      );
      for (const item of data.items ?? []) {
        const id = item.contentDetails?.videoId;
        if (id && item.status?.privacyStatus !== 'private') ids.push(id);
      }
      pageToken = data.nextPageToken ?? '';
      if (ids.length >= maxPlaylistVideos && pageToken) {
        truncated = true;
        break;
      }
    } while (pageToken);
    return { ids: ids.slice(0, maxPlaylistVideos), truncated };
  }

  /** Resolves a link to { type, videos, unavailable, truncated }. */
  async function resolve(link) {
    const target = parseYoutubeUrl(link);

    if (!apiKey) {
      if (target.type === 'playlist') {
        throw new HttpError(503, 'Importing playlists needs a YouTube API key. Ask the administrator to set YOUTUBE_API_KEY, or add videos one by one.', 'youtube_key_missing');
      }
      const data = await getJson(
        `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${target.id}`)}`,
        { allow404: true },
      );
      if (!data) throw notFound('Video not found, or it is private or cannot be embedded.');
      return {
        type: 'video',
        unavailable: 0,
        truncated: false,
        videos: [{ youtubeId: target.id, title: data.title ?? 'Untitled video', channel: data.author_name ?? '', durationSec: 0, thumbnailUrl: thumbnailFor(target.id) }],
      };
    }

    if (target.type === 'video') {
      const map = await videosByIds([target.id]);
      const video = map.get(target.id);
      if (!video) throw notFound('Video not found, or it is private.');
      if (!video.playable) throw badRequest('That video cannot be added (live streams and videos that block embedding are not supported).');
      return { type: 'video', unavailable: 0, truncated: false, videos: [strip(video)] };
    }

    const { ids, truncated } = await playlistVideoIds(target.id);
    const map = await videosByIds(ids);
    const videos = [];
    let unavailable = 0;
    const seen = new Set();
    for (const id of ids) {
      const video = map.get(id);
      if (!video || !video.playable) {
        unavailable += 1;
        continue;
      }
      if (seen.has(id)) continue;
      seen.add(id);
      videos.push(strip(video));
    }
    if (videos.length === 0) throw badRequest('That playlist has no videos that can be added.');
    return { type: 'playlist', unavailable, truncated, videos };
  }

  return { resolve };
}

const strip = ({ playable, ...rest }) => rest;
