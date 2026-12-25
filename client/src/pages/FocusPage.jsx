import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api';
import ConfirmDialog from '../components/ConfirmDialog';
import Icon from '../components/Icon';
import Select from '../components/Select';
import { Card, ErrorState, GhostButton, GlowButton, PageHeader, PageLoader, XpChip, cx } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { useData } from '../context/DataContext';
import { useToast } from '../context/ToastContext';
import { useAsync } from '../hooks/useAsync';
import { clock, plural, timeAgo } from '../utils/format';

const PRESETS = [25, 45, 60];
const BREAK_MIN = 5;
const R = 124;
const C = 2 * Math.PI * R;

function Ring({ fraction, children, breakMode }) {
  const offset = C * (1 - Math.max(0, Math.min(1, fraction)));
  return (
    <div className="bk-timer__ring">
      <svg viewBox="0 0 264 264" aria-hidden="true">
        <circle className="bk-timer__track" cx="132" cy="132" r={R} />
        <circle className={cx('bk-timer__arc', breakMode && 'bk-timer__arc--break')} cx="132" cy="132" r={R} strokeDasharray={C} strokeDashoffset={offset} />
      </svg>
      <div className="bk-timer__center">{children}</div>
    </div>
  );
}

const minutesLabel = (min) => (min >= 60 ? `${Math.floor(min / 60)}h ${min % 60}m` : `${min} min`);

/** Pomodoro: create a study block, stay with it until the time is up, earn XP. */
export default function FocusPage() {
  const { version, bump } = useData();
  const { user, setUser } = useAuth();
  const toast = useToast();
  const { data, error, loading, reload } = useAsync(() => api.get('/pomodoro'), [version]);
  const subjectsReq = useAsync(() => api.get('/subjects'), [version]);

  const [preset, setPreset] = useState(25);
  const [custom, setCustom] = useState('');
  const [label, setLabel] = useState('');
  const [subjectId, setSubjectId] = useState('');
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState('');

  const [session, setSession] = useState(null); // the running block
  const [offset, setOffset] = useState(0); // server clock minus this computer's clock
  const [now, setNow] = useState(() => Date.now());
  const [result, setResult] = useState(null); // the block that just finished
  const [onBreak, setOnBreak] = useState(null); // { endsAt } (a break is only kept on this screen)
  const [confirmCancel, setConfirmCancel] = useState(false);
  const completing = useRef(false);

  // Pick up a block that is already running (page reload, another tab).
  useEffect(() => {
    if (!data) return;
    setOffset(Date.parse(data.now) - Date.now());
    if (data.active) setSession((s) => (s && s.id === data.active.id ? s : data.active));
  }, [data]);

  const ticking = Boolean(session || onBreak);
  useEffect(() => {
    if (!ticking) return undefined;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, [ticking]);

  const serverNow = now + offset;
  const remainingMs = session ? Date.parse(session.endsAt) - serverNow : 0;
  const totalMs = session ? session.durationMin * 60_000 : 0;
  const breakLeftMs = onBreak ? onBreak.endsAt - now : 0;

  // Show the countdown in the browser tab.
  useEffect(() => {
    const previous = document.title;
    if (session) document.title = `${clock(Math.max(0, Math.ceil(remainingMs / 1000)))} · Focus · Trackify`;
    else if (onBreak) document.title = `${clock(Math.max(0, Math.ceil(breakLeftMs / 1000)))} · Break · Trackify`;
    return () => {
      document.title = previous;
    };
  }, [session, onBreak, remainingMs, breakLeftMs]);

  const finish = useCallback(
    async (block) => {
      completing.current = true;
      try {
        const res = await api.post(`/pomodoro/${block.id}/complete`);
        setUser(res.user);
        setSession(null);
        setResult({ session: res.session, xp: res.xpAwarded });
        if (res.xpAwarded > 0) toast.success('Study block complete', res.xpAwarded);
        if (res.user.level > user.level) toast.success(`Level up! You reached Level ${res.user.level}`);
        bump();
      } catch (err) {
        toast.error(err.message);
        setTimeout(() => {
          completing.current = false; // lets the effect below try again
        }, 3000);
      }
    },
    [bump, setUser, toast, user.level],
  );

  useEffect(() => {
    if (session && remainingMs <= 0 && !completing.current) finish(session);
  }, [session, remainingMs, finish]);

  useEffect(() => {
    if (onBreak && breakLeftMs <= 0) {
      setOnBreak(null);
      toast.success('Break over. Ready for another block?');
    }
  }, [onBreak, breakLeftMs, toast]);

  if (loading) return <PageLoader />;
  if (error && !data) return <ErrorState error={error} onRetry={reload} />;

  const { rules, today, recent } = data;
  const subjects = subjectsReq.data?.subjects ?? [];

  const start = async (e) => {
    e.preventDefault();
    if (busy) return;
    setFormError('');
    const durationMin = custom.trim() ? Number(custom) : preset;
    if (!Number.isInteger(durationMin) || durationMin < rules.minMin || durationMin > rules.maxMin) {
      setFormError(`Choose between ${rules.minMin} and ${rules.maxMin} minutes.`);
      return;
    }
    setBusy(true);
    try {
      const res = await api.post('/pomodoro', {
        durationMin,
        ...(label.trim() ? { label: label.trim() } : {}),
        ...(subjectId ? { subjectId: Number(subjectId) } : {}),
      });
      completing.current = false;
      setOffset(Date.parse(res.now) - Date.now());
      setNow(Date.now());
      setResult(null);
      setOnBreak(null);
      setSession(res.session);
      bump();
    } catch (err) {
      setFormError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const cancel = async () => {
    await api.post(`/pomodoro/${session.id}/cancel`);
    setSession(null);
    completing.current = false;
    bump();
    toast.success('Study block cancelled');
  };

  const startBreak = () => {
    setResult(null);
    setNow(Date.now());
    setOnBreak({ endsAt: Date.now() + BREAK_MIN * 60_000 });
  };

  let panel;
  if (session) {
    const left = Math.max(0, Math.ceil(remainingMs / 1000));
    panel = (
      <Card className="bk-timer">
        <Ring fraction={remainingMs / totalMs}>
          <span className="bk-timer__time" role="timer" aria-live="off">{clock(left)}</span>
          <span className="bk-timer__state">{left === 0 ? 'Finishing' : 'Focus'}</span>
        </Ring>
        <div>
          <div className="bk-timer__title">{session.label}</div>
          <div className="bk-timer__meta">{minutesLabel(session.durationMin)} block{session.subjectName ? ` · ${session.subjectName}` : ''} · +{rules.xp} XP when done</div>
        </div>
        <div className="bk-timer__actions">
          <GhostButton icon="x" onClick={() => setConfirmCancel(true)}>Give up block</GhostButton>
        </div>
      </Card>
    );
  } else if (onBreak) {
    const left = Math.max(0, Math.ceil(breakLeftMs / 1000));
    panel = (
      <Card className="bk-timer">
        <Ring fraction={breakLeftMs / (BREAK_MIN * 60_000)} breakMode>
          <span className="bk-timer__time">{clock(left)}</span>
          <span className="bk-timer__state">Break</span>
        </Ring>
        <div>
          <div className="bk-timer__title">Rest your eyes</div>
          <div className="bk-timer__meta">Stand up, stretch, drink some water.</div>
        </div>
        <div className="bk-timer__actions">
          <GhostButton onClick={() => setOnBreak(null)}>Skip break</GhostButton>
        </div>
      </Card>
    );
  } else if (result) {
    panel = (
      <Card className="bk-timer is-done">
        <Ring fraction={1}>
          <span className="bk-timer__time" style={{ fontSize: 44 }}><Icon name="check" size={52} stroke={2.5} /></span>
          <span className="bk-timer__state">Complete</span>
        </Ring>
        <div>
          <div className="bk-timer__title">{result.session.label}</div>
          <div className="bk-timer__meta">
            {minutesLabel(result.session.durationMin)} of focus{result.xp > 0 ? ` · +${result.xp} XP earned` : ''}
          </div>
        </div>
        <div className="bk-timer__actions">
          <GhostButton icon="clock" onClick={startBreak}>Take a {BREAK_MIN} min break</GhostButton>
          <GlowButton icon="plus" onClick={() => setResult(null)}>New block</GlowButton>
        </div>
      </Card>
    );
  } else {
    const chosen = custom.trim() ? Number(custom) : preset;
    panel = (
      <Card as="form" className="bk-setup" onSubmit={start} noValidate>
        <div>
          <h2 className="bk-h2">New study block</h2>
          <p className="bk-panel__sub">Pick a length, stay with it until the timer ends, and earn {rules.xp} XP.</p>
        </div>

        <div className="bk-field">
          <span className="bk-label" id="focus-length">Length</span>
          <div className="bk-presets" role="group" aria-labelledby="focus-length">
            {PRESETS.map((m) => (
              <button
                key={m}
                type="button"
                className={cx('bk-preset', !custom.trim() && preset === m && 'is-active')}
                aria-pressed={!custom.trim() && preset === m}
                onClick={() => {
                  setPreset(m);
                  setCustom('');
                }}
              >
                {m} min
              </button>
            ))}
          </div>
          <div className="bk-custom">
            <input
              id="focus-custom"
              className="bk-input"
              type="number"
              inputMode="numeric"
              min={rules.minMin}
              max={rules.maxMin}
              placeholder="Custom"
              aria-label="Custom length in minutes"
              value={custom}
              onChange={(e) => setCustom(e.target.value)}
            />
            <span className="bk-hint">minutes ({rules.minMin} to {rules.maxMin})</span>
          </div>
        </div>

        <div className="bk-field">
          <label className="bk-label" htmlFor="focus-label">What will you study? <span style={{ color: 'var(--bk-dim)' }}>(optional)</span></label>
          <input id="focus-label" className="bk-input" value={label} onChange={(e) => setLabel(e.target.value)} maxLength={80} placeholder="e.g. Chapter 4 revision" autoComplete="off" />
        </div>

        {subjects.length > 0 && (
          <div className="bk-field">
            <label className="bk-label" htmlFor="focus-subject">Subject <span style={{ color: 'var(--bk-dim)' }}>(optional)</span></label>
            <Select
              id="focus-subject"
              value={subjectId}
              onChange={setSubjectId}
              options={[{ value: '', label: 'No subject' }, ...subjects.map((x) => ({ value: String(x.id), label: x.name, color: x.color }))]}
            />
          </div>
        )}

        {formError && <div className="bk-banner" role="alert">{formError}</div>}

        <GlowButton type="submit" size="lg" icon="timer" loading={busy} block>
          Start {Number.isInteger(chosen) && chosen > 0 ? minutesLabel(chosen) : ''} block
        </GlowButton>
      </Card>
    );
  }

  return (
    <>
      <PageHeader title="Focus timer" subtitle={`Create a study block. Finish it to earn ${rules.xp} XP, and it counts towards your streak.`} />

      <div className="bk-focus">
        {panel}

        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          <Card as="section" className="bk-panel">
            <h2 className="bk-h2">Today</h2>
            <div className="bk-today-stats" style={{ marginTop: 18 }}>
              <div className="bk-mini">
                <div className="bk-mini__value">{today.blocks}</div>
                <div className="bk-mini__label">{today.blocks === 1 ? 'block done' : 'blocks done'}</div>
              </div>
              <div className="bk-mini">
                <div className="bk-mini__value">{minutesLabel(today.focusMin)}</div>
                <div className="bk-mini__label">focused</div>
              </div>
            </div>
          </Card>

          <Card as="section" className="bk-panel bk-panel--list">
            <div className="bk-panel__head bk-panel__head--pad">
              <h2 className="bk-h2">Recent blocks</h2>
            </div>
            {recent.length === 0 ? (
              <p className="bk-panel__sub" style={{ padding: '4px 12px 14px' }}>Finished blocks show up here.</p>
            ) : (
              recent.map((b) => (
                <div key={b.id} className="bk-row">
                  <span className="bk-event-tile"><Icon name="timer" size={16} stroke={2} /></span>
                  <div className="bk-row__body">
                    <div className="bk-row__title">{b.label}</div>
                    <div className="bk-row__sub">{plural(b.durationMin, 'min')}{b.subjectName ? ` · ${b.subjectName}` : ''} · {timeAgo(b.completedAt)}</div>
                  </div>
                  <XpChip>+{rules.xp} XP</XpChip>
                </div>
              ))
            )}
          </Card>
        </div>
      </div>

      <ConfirmDialog
        open={confirmCancel}
        title="Give up this block?"
        text="You won't earn XP for it. You can start a new block any time."
        confirmLabel="Give up"
        onConfirm={cancel}
        onClose={() => setConfirmCancel(false)}
      />
    </>
  );
}
