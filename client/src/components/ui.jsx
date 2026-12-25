import { useEffect, useRef, useState } from 'react';
import Icon from './Icon';

export const cx = (...parts) => parts.filter(Boolean).join(' ');

export function Card({ as: Tag = 'div', className, children, ...rest }) {
  return (
    <Tag className={cx('bk-card', className)} {...rest}>
      {children}
    </Tag>
  );
}

export function Spinner({ large }) {
  return <span className={cx('bk-spinner', large && 'bk-spinner--lg')} role="status" aria-label="Loading" />;
}

/** Primary white button with the glow. */
export function GlowButton({ size, icon, iconPosition = 'left', loading, block, children, className, type = 'button', disabled, ...rest }) {
  return (
    <button type={type} className={cx('bk-btn bk-btn--glow', size && `bk-btn--${size}`, block && 'bk-btn--block', className)} disabled={disabled || loading} {...rest}>
      {loading ? <Spinner /> : icon && iconPosition === 'left' && <Icon name={icon} size={14} stroke={2.5} />}
      <span>{children}</span>
      {!loading && icon && iconPosition === 'right' && <Icon name={icon} size={14} stroke={2.25} />}
    </button>
  );
}

export function GhostButton({ size, icon, children, className, type = 'button', ...rest }) {
  return (
    <button type={type} className={cx('bk-btn bk-btn--ghost', size && `bk-btn--${size}`, className)} {...rest}>
      {icon && <Icon name={icon} size={14} stroke={2.25} />}
      {children}
    </button>
  );
}

export function XpChip({ children, muted }) {
  return <span className={cx('bk-xp', muted && 'bk-xp--muted')}>{children}</span>;
}

/** Solid white bar with glow. pct is 0-100. */
export function ProgressBar({ pct, thin, label }) {
  const value = Math.max(0, Math.min(100, Math.round(pct || 0)));
  return (
    <div className={cx('bk-progress', thin && 'bk-progress--thin')} role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={value}>
      <div className="bk-progress__fill" style={{ width: `${value}%` }} />
    </div>
  );
}

const MAX_TILES = 40;

/**
 * One tile per video: lit when the video is completed.
 * Subjects with more than 40 videos are grouped (each tile covers several videos;
 * it is lit when all of them are done, and grey when only some are).
 */
export function TileProgress({ tiles, label }) {
  const total = tiles.length;
  const done = tiles.reduce((n, t) => n + t, 0);
  let cells;
  if (total <= MAX_TILES) {
    cells = tiles.map((t) => (t ? 'on' : 'off'));
  } else {
    const size = total / MAX_TILES;
    cells = Array.from({ length: MAX_TILES }, (_, g) => {
      const slice = tiles.slice(Math.floor(g * size), Math.floor((g + 1) * size));
      const sum = slice.reduce((n, t) => n + t, 0);
      return sum === slice.length ? 'on' : sum > 0 ? 'part' : 'off';
    });
  }
  return (
    <div
      className={cx('bk-tiles', cells.length > 24 && 'bk-tiles--dense')}
      role="progressbar"
      aria-label={label ?? `${done} of ${total} videos completed`}
      aria-valuemin={0}
      aria-valuemax={total}
      aria-valuenow={done}
    >
      {cells.map((c, i) => (
        <span key={i} style={{ '--i': i }} className={cx('bk-tile-seg', c === 'on' && 'is-on', c === 'part' && 'is-part')} />
      ))}
    </div>
  );
}

export function Tabs({ tabs, value, onChange, small }) {
  return (
    <div className={cx('bk-tabs', small && 'bk-tabs--sm')} role="tablist">
      {tabs.map((t) => (
        <button key={t.id} type="button" role="tab" aria-selected={value === t.id} className={cx('bk-tab', value === t.id && 'is-active')} onClick={() => onChange(t.id)}>
          <span>{t.label}</span>
          {t.count !== undefined && <span className="bk-tab__count">{t.count}</span>}
        </button>
      ))}
    </div>
  );
}

export function PageHeader({ title, subtitle, action }) {
  return (
    <div className="bk-title-row">
      <div style={{ minWidth: 0 }}>
        <h1 className="bk-h1 bk-glow-text">{title}</h1>
        {subtitle && <p className="bk-sub">{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}

export function EmptyState({ icon = 'inbox', title, text, compact, children }) {
  return (
    <div className={cx('bk-empty', compact && 'bk-empty--compact')}>
      <div className="bk-empty__tile">
        <Icon name={icon} size={22} className="bk-glow-icon" />
      </div>
      <h2 className="bk-empty__title">{title}</h2>
      {text && <p className="bk-empty__text">{text}</p>}
      {children && <div className="bk-empty__action">{children}</div>}
    </div>
  );
}

export function PageLoader() {
  return (
    <div className="bk-center">
      <Spinner large />
    </div>
  );
}

export function ErrorState({ error, onRetry }) {
  return (
    <EmptyState icon="x" title="Could not load this page" text={error?.message ?? 'Something went wrong.'}>
      {onRetry && <GhostButton onClick={onRetry}>Try again</GhostButton>}
    </EmptyState>
  );
}

/** Counts up to a number the first time it appears; later changes ease from the old value. */
export function CountUp({ value, duration = 800 }) {
  const [shown, setShown] = useState(typeof value === 'number' ? 0 : value);
  const from = useRef(0);
  useEffect(() => {
    if (typeof value !== 'number') return undefined;
    const start = performance.now();
    const base = from.current;
    let raf;
    const tick = (t) => {
      const k = Math.min(1, (t - start) / duration);
      const eased = 1 - (1 - k) ** 3;
      setShown(Math.round(base + (value - base) * eased));
      if (k < 1) raf = requestAnimationFrame(tick);
      else from.current = value;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, duration]);
  return typeof value === 'number' ? shown : value;
}

export function StatCard({ label, value, unit, icon, flame, small, children }) {
  return (
    <Card className={cx('bk-stat', small && 'bk-stat--sm')}>
      <div className="bk-stat__top">
        <span className="bk-stat__label">{label}</span>
        {icon && (
          <span className={cx('bk-tile', flame && 'bk-tile--flame')}>
            <Icon name={icon} size={15} stroke={2} className={flame ? 'bk-flame' : icon === 'bolt' ? 'bk-glow-icon' : undefined} />
          </span>
        )}
      </div>
      <div className="bk-stat__value">
        <span className={cx('bk-num bk-glow-text', small && 'bk-num--sm')}><CountUp value={value} /></span>
        {unit && <span className="bk-unit">{unit}</span>}
      </div>
      {children && <div className="bk-stat__foot">{children}</div>}
    </Card>
  );
}
