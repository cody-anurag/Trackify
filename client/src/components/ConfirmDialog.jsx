import { useState } from 'react';
import Modal from './Modal';
import { GhostButton, GlowButton } from './ui';

/** "Are you sure?" dialog. `onConfirm` may be async; errors are shown inside the dialog. */
export default function ConfirmDialog({ open, title, text, confirmLabel = 'Delete', onConfirm, onClose }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const run = async () => {
    setBusy(true);
    setError('');
    try {
      await onConfirm();
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      busy={busy}
      title={title}
      subtitle={text}
      footer={
        <>
          <GhostButton onClick={onClose} disabled={busy}>Cancel</GhostButton>
          <GlowButton onClick={run} loading={busy} data-autofocus>{confirmLabel}</GlowButton>
        </>
      }
    >
      {error && <div className="bk-banner" role="alert" style={{ marginTop: 16 }}>{error}</div>}
    </Modal>
  );
}
