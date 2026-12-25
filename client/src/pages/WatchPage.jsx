import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api';
import Icon from '../components/Icon';
import VideoThumb from '../components/VideoThumb';
import YouTubePlayer from '../components/YouTubePlayer';
import { Card, EmptyState, ErrorState, GhostButton, GlowButton, PageLoader, ProgressBar, Spinner, XpChip, cx } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { useData } from '../context/DataContext';
import { useToast } from '../context/ToastContext';
import { useAsync } from '../hooks/useAsync';
import { clock, durationLabel } from '../utils/format';

const REPORT_EVERY_SEC = 15;
const AUTO_COMPLETE_AT = 0.95;
const AUTOPLAY_KEY = 'trackify.autoplay';
const STATE = { ENDED: 0, PLAYING: 1, PAUSED: 2 };

const readAutoplay = () => {
  try {
    return localStorage.getItem(AUTOPLAY_KEY) !== '0';
  } catch {
    return true;
  }
};

const ERROR_TEXT = {
  2: 'This video link is invalid.',
  5: 'The player ran into a problem. Please try again.',
  100: 'This video was removed or is private.',
  101: 'The owner of this video does not allow it to be played here.',
  150: 'The owner of this video does not allow it to be played here.',
};

/** The list of videos on the right. Memoised so the once-a-second progress tick does not redraw it. */
const Queue = memo(function Queue({ subject, videos, activeId }) {
  const listRef = useRef(null);
  useEffect(() => {
    listRef.current?.querySelector('.is-active')?.scrollIntoView({ block: 'nearest' });
  }, [activeId]);
  return (
    <Card as="aside" className="bk-queue" aria-label="Videos in this subject">
      <div className="bk-queue__head">
        <div>
          <h2 className="bk-queue__title">{subject.name}</h2>
          <span className="bk-caption">{subject.completed} / {subject.total} completed</span>
        </div>
        <ProgressBar pct={subject.pct} thin label="Subject progress" />
      </div>
      <div className="bk-queue__list" ref={listRef}>
        {videos.map((v) => (
          <Link key={v.id} to={`/library/${subject.id}/${v.id}`} className={cx('bk-qrow', v.id === activeId && 'is-active')} aria-current={v.id === activeId ? 'true' : undefined}>
            <VideoThumb video={v} color={subject.color} active={v.id === activeId} />
            <span className="bk-qrow__text">
              <span className="bk-qrow__title">{v.title}</span>
              <span className="bk-qrow__sub">{v.completed ? 'Completed' : durationLabel(v.durationSec) || 'Not started'}</span>
            </span>
          </Link>
        ))}
      </div>
    </Card>
  );
});

function Watch({ subject, videos, video }) {
  const navigate = useNavigate();
  const toast = useToast();
  const { user, setUser } = useAuth();
  const { bump } = useData();

  const index = videos.findIndex((v) => v.id === video.id);
  const prev = videos[index - 1];
  const next = videos[index + 1];

  const [completed, setCompleted] = useState(video.completed);
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);
  const [playerError, setPlayerError] = useState('');
  const [pct, setPct] = useState(video.completed ? 100 : video.durationSec > 0 ? (video.watchedSec / video.durationSec) * 100 : 0);
  const [position, setPosition] = useState(video.watchedSec);
  const [duration, setDuration] = useState(video.durationSec);
  const [focus, setFocus] = useState(false);
  const [autoplay, setAutoplay] = useState(readAutoplay);
  const [upNext, setUpNext] = useState(null); // { id, seconds }

  const player = useRef(null);
  const levelRef = useRef(user.level);
  levelRef.current = user.level;
  const completedRef = useRef(video.completed);
  const busyRef = useRef(false);
  const stats = useRef({ playing: false, unsent: 0, maxPos: video.watchedSec, sentPos: video.watchedSec, duration: video.durationSec, durationSent: video.durationSec > 0, ticks: 0 });

  const startAt = !video.completed && video.watchedSec > 10 && (video.durationSec === 0 || video.watchedSec < video.durationSec - 10) ? video.watchedSec : 0;

  /** Sends watch time and position to the server. Failed sends are retried with the next report. */
  const flush = useCallback(
    (keepalive = false) => {
      const s = stats.current;
      const needDuration = s.duration > 0 && !s.durationSent;
      if (s.unsent === 0 && s.maxPos <= s.sentPos && !needDuration) return;
      if (needDuration) s.durationSent = true;
      const delta = s.unsent;
      const sentPos = s.maxPos;
      s.unsent = 0;
      s.sentPos = sentPos;
      api.put(`/videos/${video.id}/progress`, { watchedSec: Math.floor(sentPos), durationSec: Math.floor(s.duration), deltaSec: delta }, { keepalive }).catch(() => {
        s.unsent += delta;
      });
    },
    [video.id],
  );

  const complete = useCallback(
    async (auto) => {
      if (completedRef.current || busyRef.current) return;
      busyRef.current = true;
      setBusy(true);
      try {
        flush();
        const level = levelRef.current;
        const res = await api.post(`/videos/${video.id}/complete`);
        completedRef.current = true;
        setCompleted(true);
        setPct(100);
        setUser(res.user);
        if (res.xpAwarded > 0) toast.success(auto ? 'Video completed' : 'Marked as cleared', res.xpAwarded);
        else toast.success('Marked as cleared (you already earned XP for this video)');
        if (res.user.level > level) toast.success(`Level up! You reached Level ${res.user.level}`);
        bump();
        if (res.nextVideoId && readAutoplay()) setUpNext({ id: res.nextVideoId, seconds: 5 });
      } catch (err) {
        toast.error(err.message);
      } finally {
        busyRef.current = false;
        setBusy(false);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [video.id, flush, bump, setUser, toast],
  );
  const completeRef = useRef(complete);
  completeRef.current = complete;

  // One-second tick while the video plays: counts watch time, tracks position, auto-completes near the end.
  useEffect(() => {
    const timer = setInterval(() => {
      const p = player.current;
      const s = stats.current;
      if (!p || !s.playing) return;
      let pos = 0;
      try {
        pos = p.getCurrentTime();
        const d = p.getDuration();
        if (d > 0 && d !== s.duration) {
          s.duration = d;
          setDuration(d);
        }
      } catch {
        return;
      }
      s.unsent += 1;
      s.ticks += 1;
      if (pos > s.maxPos) s.maxPos = pos;
      setPosition(pos);
      if (s.duration > 0 && !completedRef.current) setPct(Math.min(100, (s.maxPos / s.duration) * 100));
      if (s.ticks % REPORT_EVERY_SEC === 0) flush();
      if (s.duration > 0 && pos >= s.duration * AUTO_COMPLETE_AT) completeRef.current(true);
    }, 1000);
    return () => clearInterval(timer);
  }, [flush]);

  // Save progress when the tab is hidden or closed, and when leaving this video.
  useEffect(() => {
    const onHide = () => document.visibilityState === 'hidden' && flush(true);
    const onPageHide = () => flush(true);
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', onPageHide);
      flush(true);
    };
  }, [flush]);

  // Esc leaves focus mode.
  useEffect(() => {
    if (!focus) return undefined;
    const onKey = (e) => e.key === 'Escape' && setFocus(false);
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [focus]);

  // "Up next in 5s" countdown after completing a video.
  useEffect(() => {
    if (!upNext) return undefined;
    if (upNext.seconds <= 0) {
      navigate(`/library/${subject.id}/${upNext.id}`);
      return undefined;
    }
    const t = setTimeout(() => setUpNext((u) => u && { ...u, seconds: u.seconds - 1 }), 1000);
    return () => clearTimeout(t);
  }, [upNext, navigate, subject.id]);

  const toggleAutoplay = () => {
    const nextValue = !autoplay;
    setAutoplay(nextValue);
    try {
      localStorage.setItem(AUTOPLAY_KEY, nextValue ? '1' : '0');
    } catch {
      /* private mode */
    }
    if (!nextValue) setUpNext(null);
  };

  const onStateChange = (state) => {
    const s = stats.current;
    s.playing = state === STATE.PLAYING;
    if (state === STATE.PAUSED) flush();
    if (state === STATE.ENDED) {
      s.playing = false;
      if (s.duration > 0) s.maxPos = s.duration;
      flush();
      complete(true);
    }
  };

  const onReady = (p) => {
    setReady(true);
    try {
      const d = p.getDuration();
      if (d > 0) {
        stats.current.duration = d;
        setDuration(d);
        flush();
      }
    } catch {
      /* not available yet */
    }
  };

  const onError = (code, message) => setPlayerError(message ?? ERROR_TEXT[code] ?? 'This video cannot be played.');

  const watchedLabel = duration > 0 ? `${clock(position)} / ${clock(duration)}` : '';

  return (
    <>
      <Link to={`/library/${subject.id}`} className="bk-back">
        <Icon name="back" size={14} stroke={2.25} /> {subject.name}
      </Link>

      <div className="bk-watch">
        <section className="bk-watch__main">
          <div className={cx('bk-stage', focus && 'is-focus')}>
            <div className="bk-player">
              <YouTubePlayer youtubeId={video.youtubeId} startSeconds={startAt} onPlayer={(p) => (player.current = p)} onReady={onReady} onStateChange={onStateChange} onError={onError} />
              {!ready && !playerError && (
                <div className="bk-player__msg" style={{ pointerEvents: 'none' }}>
                  <Spinner large />
                </div>
              )}
              {playerError && (
                <div className="bk-player__msg" role="alert">
                  <span>{playerError}</span>
                  <a className="bk-btn bk-btn--ghost" href={`https://www.youtube.com/watch?v=${video.youtubeId}`} target="_blank" rel="noopener noreferrer">
                    Open on YouTube <Icon name="external" size={14} />
                  </a>
                </div>
              )}
            </div>

            {upNext && (
              <div className="bk-upnext" role="status">
                <span>Up next in <strong>{upNext.seconds}s</strong>: {videos.find((v) => v.id === upNext.id)?.title}</span>
                <span style={{ display: 'flex', gap: 8 }}>
                  <GhostButton size="sm" onClick={() => setUpNext(null)}>Stay here</GhostButton>
                  <GlowButton size="sm" onClick={() => navigate(`/library/${subject.id}/${upNext.id}`)}>Play now</GlowButton>
                </span>
              </div>
            )}

            <div className="bk-watch__info">
              <div style={{ minWidth: 0, flex: '1 1 320px' }}>
                <div className="bk-subject__kicker bk-hide-in-focus">VIDEO {index + 1} OF {videos.length}</div>
                <h1 className="bk-h1 bk-glow-text bk-watch__title">{video.title}</h1>
                <div className="bk-watch__meta bk-hide-in-focus">
                  {video.channel && <span>{video.channel}</span>}
                  {durationLabel(duration) && <span>· {durationLabel(duration)}</span>}
                  <XpChip muted={completed}>{completed ? 'Completed' : '+20 XP'}</XpChip>
                </div>
              </div>
              <div className="bk-watch__actions">
                <GhostButton size="icon" aria-label="Previous video" disabled={!prev} onClick={() => prev && navigate(`/library/${subject.id}/${prev.id}`)} className="bk-hide-in-focus">
                  <Icon name="back" size={14} stroke={2.25} />
                </GhostButton>
                <GhostButton size="icon" aria-label="Next video" disabled={!next} onClick={() => next && navigate(`/library/${subject.id}/${next.id}`)} className="bk-hide-in-focus">
                  <Icon name="arrow" size={14} stroke={2.25} />
                </GhostButton>
                <GhostButton icon="focus" onClick={() => setFocus((f) => !f)} aria-pressed={focus}>
                  {focus ? 'Exit focus' : 'Focus mode'}
                </GhostButton>
                <GlowButton icon="check" onClick={() => complete(false)} disabled={completed} loading={busy}>
                  {completed ? 'Completed' : 'Mark as cleared'}
                </GlowButton>
              </div>
            </div>

            <div className="bk-watch__progress bk-hide-in-focus">
              <ProgressBar pct={pct} thin label="Watched" />
              <span>{completed ? '100%' : watchedLabel || `${Math.round(pct)}%`}</span>
            </div>
          </div>

          <button type="button" className="bk-link bk-hide-in-focus" style={{ alignSelf: 'flex-start' }} onClick={toggleAutoplay} aria-pressed={autoplay}>
            Autoplay next video: <strong style={{ color: '#fff' }}>{autoplay ? 'On' : 'Off'}</strong>
          </button>
        </section>

        <Queue subject={subject} videos={videos} activeId={video.id} />
      </div>
    </>
  );
}

/** The video screen. Route: /library/:subjectId/:videoId */
export default function WatchPage() {
  const { subjectId, videoId } = useParams();
  const navigate = useNavigate();
  const { version } = useData();
  const { data, error, loading, reload } = useAsync(() => api.get(`/subjects/${subjectId}`), [subjectId, version]);

  if (loading) return <PageLoader />;
  if (error && !data) {
    return error.status === 404 ? (
      <EmptyState icon="inbox" title="Video not found" text="It may have been removed.">
        <GlowButton onClick={() => navigate('/library')}>Back to Library</GlowButton>
      </EmptyState>
    ) : (
      <ErrorState error={error} onRetry={reload} />
    );
  }
  const video = data.videos.find((v) => String(v.id) === videoId);
  if (!video) {
    return (
      <EmptyState icon="inbox" title="Video not found" text="It may have been removed from this subject.">
        <GlowButton onClick={() => navigate(`/library/${subjectId}`)}>Back to {data.subject.name}</GlowButton>
      </EmptyState>
    );
  }
  return <Watch key={video.id} subject={data.subject} videos={data.videos} video={video} />;
}
