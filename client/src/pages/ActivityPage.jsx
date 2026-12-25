import { api } from '../api';
import Icon from '../components/Icon';
import { Card, EmptyState, ErrorState, PageHeader, PageLoader, ProgressBar, StatCard, cx } from '../components/ui';
import { useData } from '../context/DataContext';
import { useAsync } from '../hooks/useAsync';
import { plural, timeAgo } from '../utils/format';

const WEEKS = 40;
const DAY_LABELS = ['Mon', '', 'Wed', '', 'Fri', '', 'Sun'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAY_MS = 86_400_000;

const utc = (day) => {
  const [y, m, d] = day.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
};
const isoDay = (ms) => new Date(ms).toISOString().slice(0, 10);
const levelFor = (n) => (n <= 0 ? 0 : Math.min(4, n));

/** 40 weeks, Monday first, ending with the current week. Cells are laid out column by column. */
function buildHeatmap(today, rows) {
  const counts = new Map(rows.map((r) => [r.date, r.count]));
  const todayMs = utc(today);
  const mondayOffset = (new Date(todayMs).getUTCDay() + 6) % 7;
  const startMs = todayMs - ((WEEKS - 1) * 7 + mondayOffset) * DAY_MS;

  const cells = [];
  for (let i = 0; i < WEEKS * 7; i += 1) {
    const ms = startMs + i * DAY_MS;
    const date = isoDay(ms);
    const future = ms > todayMs;
    const count = future ? 0 : counts.get(date) ?? 0;
    cells.push({ date, count, level: future ? 'future' : levelFor(count) });
  }

  const labels = [];
  let lastMonth = -1;
  for (let c = 0; c < WEEKS; c += 1) {
    const month = new Date(startMs + c * 7 * DAY_MS).getUTCMonth();
    if (month !== lastMonth) {
      labels.push({ col: c, text: MONTHS[month] });
      lastMonth = month;
    }
  }
  if (labels.length > 1 && labels[1].col - labels[0].col < 3) labels.shift();
  return { cells, labels };
}

const cellClass = (level) => (level === 'future' ? 'bk-cell bk-cell--future' : level === 0 ? 'bk-cell' : `bk-cell bk-cell--${level}`);

function Heatmap({ today, rows }) {
  const { cells, labels } = buildHeatmap(today, rows);
  return (
    <div className="bk-heat-scroll">
      <div className="bk-heat">
        <div className="bk-heat__months" aria-hidden="true">
          {labels.map((l) => (
            <span key={l.col} style={{ left: l.col * 24 }}>{l.text}</span>
          ))}
        </div>
        <div className="bk-heat__body">
          <div className="bk-heat__days" aria-hidden="true">
            {DAY_LABELS.map((d, i) => <span key={i}>{d}</span>)}
          </div>
          <div className="bk-heat__grid" role="img" aria-label="Videos completed per day over the last 40 weeks">
            {cells.map((c) => (
              <div key={c.date} className={cellClass(c.level)} title={c.level === 'future' ? undefined : `${c.date}: ${plural(c.count, 'video')}`} />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function EventTile({ kind }) {
  return (
    <span className="bk-event-tile">
      <Icon name={kind === 'goal' ? 'target' : kind === 'pomodoro' ? 'timer' : 'check'} size={16} stroke={kind === 'video' ? 2.25 : 2} />
    </span>
  );
}

const focusLabel = (min) => (min >= 60 ? `${Math.floor(min / 60)}h ${min % 60}m` : `${min} min`);

export default function ActivityPage() {
  const { version } = useData();
  const { data, error, loading, reload } = useAsync(() => api.get('/stats/activity'), [version]);

  if (loading) return <PageLoader />;
  if (error && !data) return <ErrorState error={error} onRetry={reload} />;

  const { today, stats, heatmap, events, subjectXp } = data;
  const maxXp = Math.max(1, ...subjectXp.map((s) => s.xp));

  return (
    <>
      <PageHeader title="Activity" subtitle="Every video you complete, every goal you clear and every day you study, in one place." />

      <div className="bk-stats bk-stats--five">
        <StatCard small label="Videos this week" value={stats.videosThisWeek} unit="completed" />
        <StatCard small label="XP this week" value={stats.xpThisWeek} unit="XP" />
        <StatCard small label="Focus this week" value={focusLabel(stats.focusMinThisWeek)} />
        <StatCard small label="Current streak" value={stats.currentStreak} unit={stats.currentStreak === 1 ? 'day' : 'days'} />
        <StatCard small label="Longest streak" value={stats.longestStreak} unit={stats.longestStreak === 1 ? 'day' : 'days'} />
      </div>

      <Card as="section" className="bk-panel" style={{ marginTop: 16 }}>
        <div className="bk-panel__head">
          <div>
            <h2 className="bk-h2">Consistency</h2>
            <p className="bk-panel__sub">Videos completed per day, last 40 weeks</p>
          </div>
          <div className="bk-legend">
            <span>Less</span>
            {[0, 1, 2, 3, 4].map((l) => <span key={l} className={cellClass(l)} />)}
            <span>More</span>
          </div>
        </div>
        <Heatmap today={today} rows={heatmap} />
      </Card>

      <div className="bk-split">
        <Card as="section" className="bk-panel bk-panel--list" style={{ flex: '2 1 480px' }}>
          <div className="bk-panel__head bk-panel__head--pad">
            <h2 className="bk-h2">Recent activity</h2>
          </div>
          {events.length > 0 ? (
            events.map((e) => (
              <div key={e.id} className="bk-row" style={{ gap: 14 }}>
                <EventTile kind={e.kind} />
                <div className="bk-row__body">
                  <div className="bk-row__title">{e.kind === 'goal' ? `Cleared goal: ${e.title}` : e.kind === 'pomodoro' ? `Finished study block: ${e.title}` : `Completed ${e.title}`}</div>
                  <div className="bk-row__sub">{e.kind === 'goal' ? 'Daily goal' : e.kind === 'pomodoro' ? e.subjectName || 'Focus timer' : e.subjectName}</div>
                </div>
                <span className="bk-row__when">{timeAgo(e.createdAt)}</span>
                <span className="bk-row__xp">+{e.xp} XP</span>
              </div>
            ))
          ) : (
            <EmptyState compact icon="pulse" title="No activity yet" text="Complete your first video and it will show up here." />
          )}
        </Card>

        <Card as="section" className="bk-panel" style={{ flex: '1 1 320px' }}>
          <h2 className="bk-h2">XP by subject</h2>
          <p className="bk-panel__sub">From videos completed</p>
          {subjectXp.length > 0 ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 18, marginTop: 22 }}>
              {subjectXp.map((s) => (
                <div key={s.name} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, fontSize: 13 }}>
                    <span style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                      <span className="bk-dot bk-dot--sm" style={{ background: s.color }} />
                      <span className="bk-row__title" style={{ fontSize: 13, fontWeight: 400 }}>{s.name}</span>
                    </span>
                    <span style={{ fontSize: 12, color: 'var(--bk-muted)' }}>{s.xp} XP</span>
                  </div>
                  <ProgressBar pct={Math.round((s.xp / maxXp) * 100)} label={`${s.name} XP`} />
                </div>
              ))}
            </div>
          ) : (
            <EmptyState compact icon="bolt" title="No XP yet" text="Your XP per subject will appear here." />
          )}
        </Card>
      </div>
    </>
  );
}
