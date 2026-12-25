import { useEffect, useRef } from 'react';

let apiPromise = null;

/** Loads the YouTube IFrame API once. */
function loadYouTubeApi() {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (!apiPromise) {
    apiPromise = new Promise((resolve, reject) => {
      const previous = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = () => {
        previous?.();
        resolve(window.YT);
      };
      const script = document.createElement('script');
      script.src = 'https://www.youtube.com/iframe_api';
      script.async = true;
      script.onerror = () => {
        apiPromise = null;
        reject(new Error('Could not load the YouTube player. Check your connection or disable the blocker that is stopping it.'));
      };
      document.head.appendChild(script);
    });
  }
  return apiPromise;
}

/**
 * YouTube player without the usual clutter: privacy-friendly host, no related videos from other channels,
 * no annotations. Report events through the callbacks; `onPlayer` hands back the player instance.
 */
export default function YouTubePlayer({ youtubeId, startSeconds = 0, onPlayer, onReady, onStateChange, onError }) {
  const hostRef = useRef(null);
  const callbacks = useRef({});
  callbacks.current = { onPlayer, onReady, onStateChange, onError };

  useEffect(() => {
    let destroyed = false;
    let player = null;
    const mount = document.createElement('div');
    hostRef.current.appendChild(mount);

    loadYouTubeApi()
      .then((YT) => {
        if (destroyed) return;
        player = new YT.Player(mount, {
          host: 'https://www.youtube-nocookie.com',
          videoId: youtubeId,
          width: '100%',
          height: '100%',
          playerVars: {
            rel: 0,
            modestbranding: 1,
            playsinline: 1,
            iv_load_policy: 3,
            enablejsapi: 1,
            start: Math.max(0, Math.floor(startSeconds)),
            origin: window.location.origin,
          },
          events: {
            onReady: (e) => {
              callbacks.current.onPlayer?.(e.target);
              callbacks.current.onReady?.(e.target);
            },
            onStateChange: (e) => callbacks.current.onStateChange?.(e.data, e.target),
            onError: (e) => callbacks.current.onError?.(e.data),
          },
        });
      })
      .catch((err) => !destroyed && callbacks.current.onError?.('load', err.message));

    return () => {
      destroyed = true;
      callbacks.current.onPlayer?.(null);
      try {
        player?.destroy();
      } catch {
        /* already gone */
      }
      mount.remove();
    };
    // The player is created once per video; start position only matters at that moment.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [youtubeId]);

  return <div className="bk-player__host" ref={hostRef} />;
}
