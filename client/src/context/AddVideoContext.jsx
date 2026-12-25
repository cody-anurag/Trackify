import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api';
import Modal from '../components/Modal';
import { GhostButton, GlowButton } from '../components/ui';
import { plural } from '../utils/format';
import { useAuth } from './AuthContext';
import { useData } from './DataContext';
import { useToast } from './ToastContext';

const AddVideoContext = createContext(null);
export const useAddVideo = () => useContext(AddVideoContext);

const looksLikePlaylist = (value) => /[?&]list=(PL|UU|OL|FL)/.test(value) || /youtube\.com\/playlist\?/.test(value);

function AddVideoDialog({ open, initialSubject, target, onClose }) {
  const navigate = useNavigate();
  const toast = useToast();
  const { bump } = useData();
  const { refreshUser } = useAuth();
  const [subjectName, setSubjectName] = useState('');
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [suggestions, setSuggestions] = useState([]);
  const toSubject = Boolean(target); // adding to one specific subject: only the link is needed

  useEffect(() => {
    if (!open) return;
    setSubjectName(initialSubject ?? '');
    setUrl('');
    setError('');
    setBusy(false);
    if (target) return;
    api.get('/subjects').then(
      (res) => setSuggestions(res.subjects.map((s) => s.name)),
      () => setSuggestions([]),
    );
  }, [open, initialSubject, target]);

  const submit = async (e) => {
    e.preventDefault();
    if (busy) return;
    setError('');
    if (!toSubject && !subjectName.trim()) return setError('Enter a subject name.');
    if (!url.trim()) return setError('Paste a YouTube video or playlist link.');
    setBusy(true);
    try {
      const res = toSubject
        ? await api.post(`/subjects/${target.id}/videos`, { url: url.trim() })
        : await api.post('/subjects/import', { subjectName: subjectName.trim(), url: url.trim() });
      bump();
      refreshUser();
      const notes = [];
      if (res.skipped) notes.push(`${plural(res.skipped, 'video')} already in this subject`);
      if (res.unavailable) notes.push(`${plural(res.unavailable, 'video')} unavailable`);
      if (res.truncated) notes.push('list was shortened to the limit');
      if (res.added === 0) toast.error('Nothing new to add: those videos are already in this subject.');
      else toast.success(`Added ${plural(res.added, 'video')} to ${res.subject.name}${notes.length ? ` (${notes.join(', ')})` : ''}`);
      onClose();
      if (res.added > 0 && !toSubject) navigate(`/library/${res.subject.id}`);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      busy={busy}
      title={toSubject ? `Add to ${target.name}` : 'Add video'}
      subtitle={toSubject ? 'Paste a YouTube video or playlist link. The videos are added to this subject.' : 'Add a YouTube video or a whole playlist to a subject. We fetch the titles and thumbnails for you.'}
    >
      <form onSubmit={submit} noValidate>
        <div className="bk-modal__body">
          {!toSubject && (
          <div className="bk-field">
            <label className="bk-label" htmlFor="av-subject">Subject name</label>
            <input
              id="av-subject"
              className="bk-input"
              list="av-subjects"
              placeholder="e.g. Engineering Mathematics"
              value={subjectName}
              onChange={(e) => setSubjectName(e.target.value)}
              maxLength={60}
              autoComplete="off"
              data-autofocus
              disabled={busy}
            />
            <datalist id="av-subjects">
              {suggestions.map((s) => (
                <option key={s} value={s} />
              ))}
            </datalist>
          </div>
          )}

          <div className="bk-field">
            <label className="bk-label" htmlFor="av-url">Link</label>
            <input
              id="av-url"
              className="bk-input"
              type="url"
              inputMode="url"
              placeholder="https://www.youtube.com/watch?v=… or a playlist link"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              autoComplete="off"
              spellCheck={false}
              disabled={busy}
              data-autofocus={toSubject ? true : undefined}
            />
            <span className="bk-hint">
              {looksLikePlaylist(url) ? <><strong>Playlist detected.</strong> Every video in it will be added.</> : 'A video link or a playlist link.'}
            </span>
          </div>

          {error && (
            <div className="bk-banner" role="alert">
              {error}
            </div>
          )}
        </div>

        <div className="bk-modal__foot">
          <GhostButton onClick={onClose} disabled={busy}>Cancel</GhostButton>
          <GlowButton type="submit" icon="plus" loading={busy}>{busy ? 'Fetching from YouTube…' : 'Add video'}</GlowButton>
        </div>
      </form>
    </Modal>
  );
}

export function AddVideoProvider({ children }) {
  const [state, setState] = useState({ open: false, subjectName: '', target: null });
  /** Opens the full dialog (subject name + link). */
  const openAddVideo = useCallback((opts = {}) => setState({ open: true, subjectName: opts.subjectName ?? '', target: null }), []);
  /** Opens the link-only dialog for one existing subject ({ id, name }). */
  const openAddToSubject = useCallback((subject) => setState({ open: true, subjectName: '', target: { id: subject.id, name: subject.name } }), []);
  const close = useCallback(() => setState((s) => ({ ...s, open: false })), []);
  const value = useMemo(() => ({ openAddVideo, openAddToSubject }), [openAddVideo, openAddToSubject]);
  return (
    <AddVideoContext.Provider value={value}>
      {children}
      <AddVideoDialog open={state.open} initialSubject={state.subjectName} target={state.target} onClose={close} />
    </AddVideoContext.Provider>
  );
}
