import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api';
import ConfirmDialog from '../components/ConfirmDialog';
import Icon from '../components/Icon';
import VideoThumb from '../components/VideoThumb';
import { Card, EmptyState, ErrorState, GhostButton, GlowButton, PageHeader, PageLoader, ProgressBar, Tabs, TileProgress, XpChip, cx } from '../components/ui';
import { useAddVideo } from '../context/AddVideoContext';
import { useAuth } from '../context/AuthContext';
import { useData } from '../context/DataContext';
import { useToast } from '../context/ToastContext';
import { useAsync } from '../hooks/useAsync';
import { durationLabel, plural } from '../utils/format';

function BackLink() {
  return (
    <Link to="/library" className="bk-back">
      <Icon name="back" size={14} stroke={2.25} /> Library
    </Link>
  );
}

function statusText(v) {
  if (v.completed) return 'Completed';
  return v.watchedSec > 0 ? 'In progress' : 'Not started';
}

/** A subject and its videos. Shown when a Library card is clicked. */
export default function SubjectPage() {
  const { subjectId } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const { version, bump } = useData();
  const { refreshUser } = useAuth();
  const { openAddToSubject } = useAddVideo();
  const [filter, setFilter] = useState(null);
  const [confirm, setConfirm] = useState(null); // { kind: 'subject' | 'video', video? }
  const { data, error, loading, reload } = useAsync(() => api.get(`/subjects/${subjectId}`), [subjectId, version]);

  if (loading) return <><BackLink /><PageLoader /></>;
  if (error && !data) {
    return (
      <>
        <BackLink />
        {error.status === 404 ? (
          <EmptyState icon="inbox" title="Subject not found" text="It may have been deleted.">
            <GlowButton onClick={() => navigate('/library')}>Back to Library</GlowButton>
          </EmptyState>
        ) : (
          <ErrorState error={error} onRetry={reload} />
        )}
      </>
    );
  }

  const { subject, videos } = data;
  const completed = videos.filter((v) => v.completed).length;
  const pending = videos.length - completed;
  const active = filter ?? (pending > 0 ? 'pending' : 'all');
  const shown = videos.filter((v) => active === 'all' || (active === 'done' ? v.completed : !v.completed));

  const removeVideo = async (video) => {
    await api.del(`/videos/${video.id}`);
    toast.success('Video removed');
    bump();
    refreshUser();
  };
  const removeSubject = async () => {
    await api.del(`/subjects/${subject.id}`);
    toast.success(`Deleted ${subject.name}`);
    bump();
    refreshUser();
    navigate('/library', { replace: true });
  };

  return (
    <>
      <BackLink />
      <PageHeader
        title={subject.name}
        subtitle={
          <>
            {plural(videos.length, 'video')} · {pending} pending · <strong className="bk-glow-text">{(pending * 20).toLocaleString()} XP</strong> waiting for you.
          </>
        }
        action={
          <div className="bk-title-actions">
            <GhostButton size="icon" aria-label={`Delete subject ${subject.name}`} onClick={() => setConfirm({ kind: 'subject' })}>
              <Icon name="trash" size={14} />
            </GhostButton>
            <GlowButton icon="plus" onClick={() => openAddToSubject(subject)}>Add video</GlowButton>
          </div>
        }
      />

      {videos.length === 0 ? (
        <EmptyState icon="play" title="No videos found" text="Add a video or playlist to this subject." />
      ) : (
        <>
          <Card className="bk-subhero">
            <div className="bk-subhero__row">
              <span className="bk-num bk-num--md bk-glow-text">{subject.pct}%</span>
              <span className="bk-caption" style={{ fontSize: 13 }}>{completed} of {videos.length} completed</span>
            </div>
            <TileProgress tiles={subject.tiles} />
          </Card>

          <Tabs
            value={active}
            onChange={setFilter}
            tabs={[
              { id: 'all', label: 'All', count: videos.length },
              { id: 'pending', label: 'Pending', count: pending },
              { id: 'done', label: 'Completed', count: completed },
            ]}
          />

          {shown.length === 0 ? (
            <EmptyState compact icon="check" title="Nothing here" text="No videos match this filter." />
          ) : (
            <div className="bk-vlist">
              {shown.map((v) => {
                const pct = v.completed ? 100 : v.durationSec > 0 ? Math.round((v.watchedSec / v.durationSec) * 100) : 0;
                return (
                  <Card as={Link} key={v.id} to={`/library/${subject.id}/${v.id}`} className={cx('bk-vrow', v.completed && 'is-done')}>
                    <VideoThumb video={v} color={subject.color} />
                    <div className="bk-vrow__body">
                      <div className="bk-vrow__title">{v.title}</div>
                      <div className="bk-vrow__meta">
                        <span>{[statusText(v), v.channel, durationLabel(v.durationSec)].filter(Boolean).join(' · ')}</span>
                        <span>{pct}%</span>
                      </div>
                      <ProgressBar pct={pct} thin label={`${v.title} progress`} />
                    </div>
                    <div className="bk-vrow__side">
                      <XpChip muted={v.completed}>{v.completed ? 'Done' : '+20 XP'}</XpChip>
                      <GhostButton
                        size="icon"
                        aria-label={`Remove ${v.title}`}
                        onClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          setConfirm({ kind: 'video', video: v });
                        }}
                      >
                        <Icon name="trash" size={14} />
                      </GhostButton>
                    </div>
                  </Card>
                );
              })}
            </div>
          )}
        </>
      )}

      <ConfirmDialog
        open={confirm?.kind === 'video'}
        title="Remove this video?"
        text={confirm?.video ? `“${confirm.video.title}” will be removed from ${subject.name}. XP you already earned stays.` : ''}
        confirmLabel="Remove"
        onConfirm={() => removeVideo(confirm.video)}
        onClose={() => setConfirm(null)}
      />
      <ConfirmDialog
        open={confirm?.kind === 'subject'}
        title={`Delete ${subject.name}?`}
        text={`This removes the subject and its ${plural(videos.length, 'video')}. XP you already earned stays.`}
        confirmLabel="Delete subject"
        onConfirm={removeSubject}
        onClose={() => setConfirm(null)}
      />
    </>
  );
}
