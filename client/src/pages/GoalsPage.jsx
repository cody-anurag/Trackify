import { api } from '../api';
import GoalsPanel from '../components/GoalsPanel';
import { Card, ErrorState, PageHeader, PageLoader, ProgressBar, TileProgress } from '../components/ui';
import { useData } from '../context/DataContext';
import { useAsync } from '../hooks/useAsync';
import { plural } from '../utils/format';

const dayLabel = (day) => new Date(`${day}T00:00:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });

export default function GoalsPage() {
  const { version } = useData();
  const { data, error, loading, reload } = useAsync(() => api.get('/goals'), [version]);

  if (loading) return <PageLoader />;
  if (error && !data) return <ErrorState error={error} onRetry={reload} />;

  const { goals, history, limit, xpPerGoal } = data;
  const done = goals.filter((g) => g.completed).length;

  return (
    <>
      <PageHeader title="Daily goals" subtitle={`Set what you want to get done today. Every goal you clear earns ${xpPerGoal} XP.`} />

      <Card className="bk-subhero">
        <div className="bk-subhero__row">
          <span className="bk-num bk-num--md bk-glow-text">{done}/{goals.length || 0}</span>
          <span className="bk-caption" style={{ fontSize: 13 }}>
            {goals.length === 0 ? 'No goals yet today' : `${plural(done, 'goal')} cleared · ${done * xpPerGoal} XP earned today`}
          </span>
        </div>
        {goals.length > 0 ? <TileProgress tiles={goals.map((g) => (g.completed ? 1 : 0))} label={`${done} of ${goals.length} goals cleared`} /> : <ProgressBar pct={0} label="Goals cleared" />}
      </Card>

      <div className="bk-split">
        <Card as="section" className="bk-panel" style={{ flex: '2 1 460px' }}>
          <h2 className="bk-h2">Today</h2>
          <p className="bk-panel__sub">Up to {limit} goals a day. Goals reset every morning.</p>
          <GoalsPanel goals={goals} limit={limit} xpPerGoal={xpPerGoal} />
        </Card>

        <Card as="section" className="bk-panel" style={{ flex: '1 1 320px' }}>
          <h2 className="bk-h2">Last 7 days</h2>
          <p className="bk-panel__sub">How many goals you cleared</p>
          {history.length === 0 ? (
            <p className="bk-panel__sub" style={{ marginTop: 18 }}>Your past goals will show up here.</p>
          ) : (
            <div className="bk-history">
              {history.map((h) => (
                <div key={h.day} className="bk-history__row">
                  <span className="bk-history__day">{dayLabel(h.day)}</span>
                  <span className="bk-history__bar"><ProgressBar thin pct={(h.done / h.total) * 100} label={`${h.done} of ${h.total} goals`} /></span>
                  <span className="bk-history__n">{h.done}/{h.total}</span>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </>
  );
}
