import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createYoutubeService } from '../src/services/youtube.js';

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const ID = (n) => `vid${String(n).padStart(8, '0')}`;

/** A fake of the YouTube Data API v3 with a 3 page playlist (120 items) plus oddities. */
function fakeApi() {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(String(url));
    const u = new URL(url);
    if (u.pathname.endsWith('/playlistItems')) {
      const page = Number(u.searchParams.get('pageToken') || 0);
      const items = [];
      for (let i = 0; i < 50; i += 1) {
        const n = page * 50 + i + 1;
        if (n > 120) break;
        items.push({ contentDetails: { videoId: ID(n) }, status: { privacyStatus: n === 3 ? 'private' : 'public' } });
      }
      return json({ items, nextPageToken: page < 2 ? String(page + 1) : undefined });
    }
    if (u.pathname.endsWith('/videos')) {
      const ids = u.searchParams.get('id').split(',');
      return json({
        items: ids
          .filter((id) => id !== ID(5)) // deleted video: not returned
          .map((id) => ({
            id,
            snippet: { title: `Title ${id}`, channelTitle: 'Chan', liveBroadcastContent: id === ID(6) ? 'live' : 'none' },
            contentDetails: { duration: 'PT1H2M3S' },
            status: { embeddable: id !== ID(7) },
          })),
      });
    }
    return json({}, 404);
  };
  return { fetchImpl, calls };
}

describe('youtube service (API key mode)', () => {
  it('imports a playlist across pages, skipping private, deleted, live and non-embeddable videos', async () => {
    const { fetchImpl } = fakeApi();
    const yt = createYoutubeService({ apiKey: 'k', fetchImpl, maxPlaylistVideos: 200 });
    const res = await yt.resolve('https://www.youtube.com/playlist?list=PLabcdefghijklmnop');
    assert.equal(res.type, 'playlist');
    assert.equal(res.truncated, false);
    // 120 items - 1 private (never fetched) = 119 ids; of those 3 are unavailable (deleted, live, no embed)
    assert.equal(res.videos.length, 116);
    assert.equal(res.unavailable, 3);
    assert.equal(res.videos[0].youtubeId, ID(1));
    assert.equal(res.videos[0].durationSec, 3723);
    assert.equal(res.videos[0].thumbnailUrl, `https://i.ytimg.com/vi/${ID(1)}/mqdefault.jpg`);
    assert.ok(!res.videos.some((v) => v.youtubeId === ID(3)));
  });

  it('truncates long playlists', async () => {
    const { fetchImpl } = fakeApi();
    const yt = createYoutubeService({ apiKey: 'k', fetchImpl, maxPlaylistVideos: 60 });
    const res = await yt.resolve('https://www.youtube.com/playlist?list=PLabcdefghijklmnop');
    assert.equal(res.truncated, true);
    assert.ok(res.videos.length <= 60);
  });

  it('resolves a single video and rejects unavailable ones', async () => {
    const { fetchImpl } = fakeApi();
    const yt = createYoutubeService({ apiKey: 'k', fetchImpl });
    const ok = await yt.resolve(`https://youtu.be/${ID(1)}`);
    assert.equal(ok.videos[0].title, `Title ${ID(1)}`);
    await assert.rejects(yt.resolve(`https://youtu.be/${ID(5)}`), (e) => e.status === 404);
    await assert.rejects(yt.resolve(`https://youtu.be/${ID(6)}`), (e) => e.status === 400);
  });

  it('maps API failures to clear errors', async () => {
    const quota = async () => json({ error: { errors: [{ reason: 'quotaExceeded' }] } }, 403);
    await assert.rejects(createYoutubeService({ apiKey: 'k', fetchImpl: quota }).resolve(`https://youtu.be/${ID(1)}`), (e) => e.status === 502 && /quota/.test(e.message));
    const down = async () => {
      throw new Error('network');
    };
    await assert.rejects(createYoutubeService({ apiKey: 'k', fetchImpl: down }).resolve(`https://youtu.be/${ID(1)}`), (e) => e.status === 502);
  });
});

describe('youtube service (no API key)', () => {
  it('adds single videos through oEmbed with an unknown duration', async () => {
    const fetchImpl = async (url) => {
      assert.match(String(url), /oembed/);
      return json({ title: 'Some lecture', author_name: 'Prof' });
    };
    const res = await createYoutubeService({ apiKey: '', fetchImpl }).resolve('https://youtu.be/dQw4w9WgXcQ');
    assert.deepEqual(res.videos[0], { youtubeId: 'dQw4w9WgXcQ', title: 'Some lecture', channel: 'Prof', durationSec: 0, thumbnailUrl: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/mqdefault.jpg' });
  });
  it('explains that playlists need a key and handles missing videos', async () => {
    const yt = createYoutubeService({ apiKey: '', fetchImpl: async () => json({}, 404) });
    await assert.rejects(yt.resolve('https://www.youtube.com/playlist?list=PLabcdefghijklmnop'), (e) => e.status === 503);
    await assert.rejects(yt.resolve('https://youtu.be/dQw4w9WgXcQ'), (e) => e.status === 404);
  });
});
