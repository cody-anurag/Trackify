import { useState } from 'react';
import { api } from '../api';
import { useAuth } from '../context/AuthContext';
import { useData } from '../context/DataContext';
import { useToast } from '../context/ToastContext';
import Icon from './Icon';
import { GhostButton, GlowButton, XpChip, cx } from './ui';

/** The list of today's goals with "clear" and "delete" actions and an input to add one. */
export default function GoalsPanel({ goals, limit, xpPerGoal, placeholder = 'What do you want to get done today?' }) {
  const { setUser, user } = useAuth();
  const { bump } = useData();
  const toast = useToast();
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(null);
  const full = goals.length >= limit;

  const add = async (e) => {
    e.preventDefault();
    const text = title.trim();
    if (!text || busy) return;
    setBusy(true);
    setError('');
    try {
      await api.post('/goals', { title: text });
      setTitle('');
      bump();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const clear = async (goal) => {
    if (goal.completed || pending) return;
    setPending(goal.id);
    try {
      const res = await api.post(`/goals/${goal.id}/complete`);
      setUser(res.user);
      if (res.xpAwarded > 0) toast.success('Goal cleared', res.xpAwarded);
      if (res.user.level > user.level) toast.success(`Level up! You reached Level ${res.user.level}`);
      bump();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setPending(null);
    }
  };

  const remove = async (goal) => {
    setPending(goal.id);
    try {
      await api.del(`/goals/${goal.id}`);
      bump();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setPending(null);
    }
  };

  return (
    <>
      {goals.length > 0 && (
        <ul className="bk-goals" style={{ listStyle: 'none', padding: 0, margin: '14px 0 0' }}>
          {goals.map((g) => (
            <li key={g.id} className="bk-goal">
              <button type="button" className={cx('bk-goal__check', g.completed && 'is-done')} onClick={() => clear(g)} disabled={g.completed || pending === g.id} aria-label={g.completed ? `${g.title} (cleared)` : `Clear goal: ${g.title}`}>
                {g.completed && <Icon name="check" size={13} stroke={3.5} />}
              </button>
              <span className={cx('bk-goal__title', g.completed && 'is-done')}>{g.title}</span>
              <XpChip muted={g.completed}>+{xpPerGoal} XP</XpChip>
              {!g.completed && (
                <GhostButton size="icon" className="bk-goal__del" aria-label={`Delete goal: ${g.title}`} onClick={() => remove(g)} disabled={pending === g.id}>
                  <Icon name="trash" size={14} />
                </GhostButton>
              )}
            </li>
          ))}
        </ul>
      )}

      <form className="bk-goal-form" onSubmit={add}>
        <label className="sr-only" htmlFor="goal-title" style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)' }}>New goal</label>
        <input id="goal-title" className="bk-input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder={full ? `Limit of ${limit} goals reached for today` : placeholder} maxLength={120} disabled={busy || full} autoComplete="off" />
        <GlowButton type="submit" icon="plus" loading={busy} disabled={full || !title.trim()}>Add</GlowButton>
      </form>
      {error && <div className="bk-banner" role="alert" style={{ marginTop: 12 }}>{error}</div>}
    </>
  );
}
