import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api';
import GoalsPanel from '../components/GoalsPanel';
import Icon from '../components/Icon';
import VideoThumb from '../components/VideoThumb';
import { Card, EmptyState, ErrorState, GhostButton, GlowButton, PageHeader, PageLoader, ProgressBar, StatCard, Tabs, XpChip, cx } from '../components/ui';
import { useAddVideo } from '../context/AddVideoContext';
import { useAuth } from '../context/AuthContext';
import { useData } from '../context/DataContext';
import { useAsync } from '../hooks/useAsync';
import { plural, todayLabel } from '../utils/format';

const CHART_HEIGHT = 200;

function niceMax(max) {
  if (max <= 4) return 4;
  const pow = 10 ** Math.floor(Math.log10(max));
  const step = [1, 2, 5, 10].find((m) => m * pow >= max);
  return step * pow;
}

function BarChart({ buckets, range }) {
  const top = niceMax(Math.max(0, ...buckets.map((b) => b.value)));
  const dense = buckets.length > 14;
  return (
    <>
      <div className="bk-chart" role="img" aria-label={`Videos completed, last ${range} days`}>
        {[
          { v: top, y: 20 },
          { v: top / 2, y: 120 },
          { v: 0, y: 220 },
        ].map((t) => (
          <div key={t.y}>
            <div className={cx('bk-chart__line', t.y === 220 && 'bk-chart__line--base')} style={{ top: t.y }} />
            <span className="bk-chart__tick" style={{ top: t.y - 8 }}>{Number.isInteger(t.v) ? t.v : t.v.toFixed(1)}</span>
          </div>
        ))}
        <div className="bk-chart__bars" style={{ gap: dense ? 4 : 14 }}>
          {buckets.map((b, i) => (
            <div key={b.date} className={cx('bk-chart__col', i === buckets.length - 1 && 'is-today')} title={`${b.label}: ${plural(b.value, 'video')}`}>
              {(!dense || b.value > 0) && <span className="bk-chart__val">{b.value}</span>}
              <div className="bk-chart__bar" style={{ '--i': i, height: (b.value / top) * CHART_HEIGHT, minHeight: b.value > 0 ? 3 : 0 }} />
            </div>
          ))}
        </div>
      </div>
      <div className="bk-chart__labels" style={{ gap: dense ? 4 : 14 }}>
        {buckets.map((b, i) => (
          <span key={b.date} className={cx(i === buckets.length - 1 && 'is-today')} style={{ fontSize: dense ? 10 : 12, visibility: !dense || buckets.length === 13 || i % 5 === 4 || i === buckets.length - 1 ? 'visible' : 'hidden' }}>
            {b.label}
          </span>
        ))}
      </div>
    </>
  );
}

export default function Dashboard() {
  const { user } = useAuth();
  const { version } = useData();
  const { openAddVideo } = useAddVideo();
  const navigate = useNavigate();
  const [range, setRange] = useState(7);
  const { data, error, loading, reload } = useAsync(() => api.get(`/stats/dashboard?range=${range}`), [range, version]);

  if (loading) return <PageLoader />;
  if (error && !data) return <ErrorState error={error} onRetry={reload} />;

  const { hasVideos, totals, streak, chart, upNext, subjects, goals } = data;
  const delta = totals.deltaWeek;
  const subtitle = hasVideos
    ? goals.total > 0
      ? `${todayLabel()} · ${goals.done} of ${plural(goals.total, 'daily goal')} done.`
      : `${todayLabel()} · Set a daily goal to earn bonus XP.`
    : `${todayLabel()} · Add your first video to get started.`;

  const action = hasVideos && upNext[0] ? (
    <div className="bk-title-actions">
      <GhostButton icon="plus" onClick={() => openAddVideo()}>Add video</GhostButton>
      <GlowButton icon="arrow" iconPosition="right" onClick={() => navigate(`/library/${upNext[0].subjectId}/${upNext[0].id}`)}>Resume learning</GlowButton>
    </div>
  ) : (
    <GlowButton icon="plus" onClick={() => openAddVideo()}>Add video</GlowButton>
  );

  return (
    <>
      <PageHeader title="Your Dashboard" subtitle={subtitle} action={action} />

      <div className="bk-stats">
        <StatCard label="Completed Videos" value={totals.completed} unit="videos" icon="check">
          {hasVideos ? (
            <div className="bk-delta">
              <strong><Icon name="trend" size={14} stroke={2.25} />{delta >= 0 ? `+${delta}` : `−${Math.abs(delta)}`}</strong>
              <span>vs previous 7 days</span>
            </div>
          ) : (
            <span>Videos you finish show up here</span>
          )}
        </StatCard>

        <StatCard label="Pending Videos" value={totals.pending} unit="videos" icon="layers">
          <ProgressBar pct={totals.pct} label="Completed share" />
          <span>{hasVideos ? `${totals.pct}% of your videos completed` : 'Add a video to start tracking'}</span>
        </StatCard>

        <StatCard label="Daily Streak" value={streak.current} unit={streak.current === 1 ? 'day' : 'days'} icon="flame" flame={streak.current > 0}>
          <div className="bk-streak-segs" aria-label="Last 7 days">
            {streak.last7.map((on, i) => (
              <span key={i} className={cx('bk-streak-seg', on ? 'is-on' : i === 6 ? 'is-next' : 'is-off')} />
            ))}
          </div>
          <span>
            {streak.studiedToday ? 'You studied today. Nice work.' : streak.current > 0 ? `Study today to reach day ${streak.current + 1}` : 'Watch a video to start your streak'}
          </span>
        </StatCard>

        <StatCard label="Total XP" value={user.xp.toLocaleString()} unit="XP" icon="bolt">
          <ProgressBar pct={user.levelPct} label="Progress to next level" />
          <span>{user.xpToNext} XP to Level {user.level + 1}</span>
        </StatCard>
      </div>

      {!hasVideos ? (
        <EmptyState icon="layers" title="Nothing to study yet" text="Add a YouTube video or playlist and your dashboard will fill up with progress, streaks and goals." />
      ) : (
        <div className="bk-split bk-split--2-1">
          <Card as="section" className="bk-panel">
            <div className="bk-panel__head">
              <div>
                <h2 className="bk-h2">Videos completed</h2>
                <p className="bk-panel__sub">{range === 90 ? 'Last 90 days, weekly' : `Last ${range} days`} · {chart.total} total</p>
              </div>
              <Tabs small value={range} onChange={setRange} tabs={[{ id: 7, label: '7D' }, { id: 30, label: '30D' }, { id: 90, label: '90D' }]} />
            </div>
            <BarChart buckets={chart.buckets} range={range} />
          </Card>

          <Card as="section" className="bk-panel bk-panel--list" style={{ display: 'flex', flexDirection: 'column' }}>
            <div className="bk-panel__head bk-panel__head--pad">
              <h2 className="bk-h2">Up next</h2>
              <Link to="/library" className="bk-link">View all</Link>
            </div>
            {upNext.length === 0 ? (
              <EmptyState compact icon="check" title="All caught up" text="You have completed every video." />
            ) : (
              upNext.map((item) => (
                <Link key={item.id} to={`/library/${item.subjectId}/${item.id}`} className="bk-row" style={{ gap: 12 }}>
                  <VideoThumb video={{ ...item, thumbnailUrl: item.thumbnailUrl, completed: false }} color={item.color} className="bk-thumb--sm" />
                  <div className="bk-row__body">
                    <div className="bk-row__title">{item.title}</div>
                    <div className="bk-row__sub">{item.subjectName}</div>
                  </div>
                  <XpChip>+{item.xp} XP</XpChip>
                </Link>
              ))
            )}
          </Card>
        </div>
      )}

      <div className="bk-split bk-split--2-1">
        <Card as="section" className="bk-panel">
          <div className="bk-panel__head">
            <div>
              <h2 className="bk-h2">Daily goals</h2>
              <p className="bk-panel__sub">{goals.total > 0 ? `${goals.done} of ${goals.total} cleared` : `Clear a goal to earn ${goals.xpPerGoal} XP`}</p>
            </div>
            <Link to="/goals" className="bk-link">Manage</Link>
          </div>
          <GoalsPanel goals={goals.items} limit={goals.limit} xpPerGoal={goals.xpPerGoal} />
        </Card>

        <Card as="section" className="bk-panel">
          <div className="bk-panel__head">
            <div>
              <h2 className="bk-h2">Subjects</h2>
              <p className="bk-panel__sub">Your progress per subject</p>
            </div>
            <Link to="/library" className="bk-link">View all</Link>
          </div>
          {subjects.length === 0 ? (
            <EmptyState compact icon="book" title="No subjects yet" text="Add a video to create your first subject." />
          ) : (
            <div style={{ marginTop: 14 }}>
              {subjects.map((s) => (
                <Link key={s.id} to={`/library/${s.id}`} className="bk-subrow">
                  <span className="bk-dot" style={{ background: s.color }} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="bk-row__title">{s.name}</div>
                    <ProgressBar thin pct={s.pct} label={`${s.name} progress`} />
                  </div>
                  <span className="bk-subrow__pct">{s.completed}/{s.total}</span>
                </Link>
              ))}
            </div>
          )}
        </Card>
      </div>
    </>
  );
}
