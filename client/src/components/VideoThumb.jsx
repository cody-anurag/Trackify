import { useState } from 'react';
import { durationLabel, rgb } from '../utils/format';
import Icon from './Icon';
import { cx } from './ui';

/** The real YouTube thumbnail, with play icon, duration, progress strip and a check when completed. */
export default function VideoThumb({ video, color, active, className }) {
  const [broken, setBroken] = useState(false);
  const pct = video.completed ? 100 : video.durationSec > 0 ? Math.min(100, (video.watchedSec / video.durationSec) * 100) : 0;
  const dur = durationLabel(video.durationSec);
  return (
    <span className={cx('bk-thumb', active && 'is-active', video.completed && 'is-done', className)} style={{ '--tc': rgb(color) }}>
      {video.thumbnailUrl && !broken && <img className="bk-thumb__img" src={video.thumbnailUrl} alt="" loading="lazy" onError={() => setBroken(true)} />}
      <span className="bk-thumb__play">
        <Icon name={active ? 'pulse' : 'play'} size={14} stroke={2} />
      </span>
      {dur && <span className="bk-thumb__dur">{dur}</span>}
      {video.completed && (
        <span className="bk-thumb__done">
          <Icon name="check" size={10} stroke={3.5} />
        </span>
      )}
      <span className="bk-thumb__bar">
        <span style={{ width: `${pct}%` }} />
      </span>
    </span>
  );
}
