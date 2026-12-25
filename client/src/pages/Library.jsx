import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import Icon from '../components/Icon';
import { Card, EmptyState, ErrorState, GlowButton, PageHeader, PageLoader, Tabs, TileProgress, XpChip, cx } from '../components/ui';
import { useAddVideo } from '../context/AddVideoContext';
import { useData } from '../context/DataContext';
import { useAsync } from '../hooks/useAsync';
import { plural } from '../utils/format';

function statusOf(s) {
  if (s.total > 0 && s.pending === 0) return { key: 'done', label: 'Completed' };
  if (s.pct >= 75) return { key: 'almost', label: 'Almost there' };
  return { key: 'progress', label: s.completed > 0 ? 'In progress' : 'Not started' };
}

function SubjectCard({ subject }) {
  const st = statusOf(subject);
  const done = st.key === 'done';
  return (
    <Card as={Link} to={`/library/${subject.id}`} className="bk-subject" aria-label={`Open ${subject.name}`}>
      <div className="bk-subject__top">
        <span className="bk-tile bk-tile--lg">
          <Icon name="book" />
          <span className="bk-subject__dot" style={{ background: subject.color }} />
        </span>
        <span className={cx('bk-pill', st.key === 'almost' && 'bk-pill--almost', done && 'bk-pill--done')}>{st.label}</span>
      </div>

      <div>
        <h2 className="bk-subject__name">{subject.name}</h2>
        <div className="bk-subject__count">
          <span className="bk-num bk-num--md bk-glow-text">{subject.total}</span>
          <span className="bk-caption" style={{ fontSize: 13 }}>{subject.total === 1 ? 'video' : 'videos'}</span>
        </div>
      </div>

      <div className="bk-subject__bar">
        <TileProgress tiles={subject.tiles} />
        <div className="bk-subject__meta">
          <span>{subject.completed} completed</span>
          <span>{subject.pending} pending</span>
        </div>
      </div>

      <div className="bk-subject__foot">
        <div className="bk-subject__next">
          <div className="bk-subject__kicker">{done ? 'STATUS' : 'UP NEXT'}</div>
          <div className="bk-subject__lecture">{done ? 'All videos completed' : subject.next?.title}</div>
        </div>
        <div className="bk-subject__actions">
          <XpChip muted={done}>{done ? 'Mastered' : `+${subject.xpRemaining} XP`}</XpChip>
          <span className="bk-btn bk-btn--ghost bk-btn--icon" aria-hidden="true"><Icon name="arrow" size={14} stroke={2.25} /></span>
        </div>
      </div>
    </Card>
  );
}

export default function Library() {
  const { version } = useData();
  const { openAddVideo } = useAddVideo();
  const [filter, setFilter] = useState('all');
  const { data, error, loading, reload } = useAsync(() => api.get('/subjects'), [version]);

  const action = <GlowButton icon="plus" onClick={() => openAddVideo()}>Add video</GlowButton>;
  if (loading) return <PageFrame title="Library" action={action}><PageLoader /></PageFrame>;
  if (error && !data) return <ErrorState error={error} onRetry={reload} />;

  const subjects = data.subjects;
  const pendingVideos = subjects.reduce((n, s) => n + s.pending, 0);
  const isDone = (s) => s.total > 0 && s.pending === 0;
  const shown = subjects.filter((s) => filter === 'all' || (filter === 'done' ? isDone(s) : !isDone(s)));

  const subtitle = subjects.length ? (
    <>
      {plural(subjects.length, 'subject')} · {plural(pendingVideos, 'video')} pending · <strong className="bk-glow-text">{(pendingVideos * 20).toLocaleString()} XP</strong> waiting for you.
    </>
  ) : (
    'Add YouTube videos and playlists, then study them without distractions.'
  );

  return (
    <>
      <PageHeader title="Library" subtitle={subtitle} action={action} />
      {subjects.length === 0 ? (
        <EmptyState icon="inbox" title="No videos found" text="Add a video or a playlist to start learning, earning XP and building your streak." />
      ) : (
        <>
          <Tabs
            value={filter}
            onChange={setFilter}
            tabs={[
              { id: 'all', label: 'All', count: subjects.length },
              { id: 'progress', label: 'In progress', count: subjects.filter((s) => !isDone(s)).length },
              { id: 'done', label: 'Completed', count: subjects.filter(isDone).length },
            ]}
          />
          {shown.length === 0 ? (
            <EmptyState compact icon="inbox" title="Nothing here" text="No subjects match this filter." />
          ) : (
            <div className="bk-grid-cards">
              {shown.map((s) => (
                <SubjectCard key={s.id} subject={s} />
              ))}
            </div>
          )}
        </>
      )}
    </>
  );
}

function PageFrame({ title, action, children }) {
  return (
    <>
      <PageHeader title={title} action={action} />
      {children}
    </>
  );
}
