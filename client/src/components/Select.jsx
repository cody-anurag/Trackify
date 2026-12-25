import { useCallback, useEffect, useId, useRef, useState } from 'react';
import Icon from './Icon';
import { cx } from './ui';

/**
 * A dropdown that matches the app instead of the browser's native menu.
 * options: [{ value, label, color? }]. Keyboard: arrows, Home/End, Enter/Space, Esc, type to jump.
 */
export default function Select({ id, value, onChange, options, ariaLabel, disabled }) {
  const uid = useId();
  const listId = `${uid}-list`;
  const root = useRef(null);
  const listRef = useRef(null);
  const typed = useRef({ text: '', at: 0 });
  const [open, setOpen] = useState(false);
  const selectedIndex = Math.max(0, options.findIndex((o) => o.value === value));
  const [active, setActive] = useState(selectedIndex);
  const selected = options[selectedIndex];

  const close = useCallback(() => setOpen(false), []);
  const openMenu = () => {
    setActive(selectedIndex);
    setOpen(true);
  };
  const choose = (i) => {
    onChange(options[i].value);
    close();
  };

  // Close when clicking elsewhere.
  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => {
      if (!root.current?.contains(e.target)) close();
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [open, close]);

  // Keep the highlighted option in view.
  useEffect(() => {
    if (open) listRef.current?.children[active]?.scrollIntoView({ block: 'nearest' });
  }, [open, active]);

  const onKeyDown = (e) => {
    if (disabled) return;
    const last = options.length - 1;
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        if (!open) openMenu();
        else setActive((a) => Math.min(last, a + 1));
        break;
      case 'ArrowUp':
        e.preventDefault();
        if (!open) openMenu();
        else setActive((a) => Math.max(0, a - 1));
        break;
      case 'Home':
        if (open) { e.preventDefault(); setActive(0); }
        break;
      case 'End':
        if (open) { e.preventDefault(); setActive(last); }
        break;
      case 'Enter':
      case ' ':
        e.preventDefault();
        if (open) choose(active);
        else openMenu();
        break;
      case 'Escape':
        if (open) { e.preventDefault(); e.stopPropagation(); close(); }
        break;
      case 'Tab':
        close();
        break;
      default:
        if (e.key.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey) {
          const now = Date.now();
          typed.current = { text: (now - typed.current.at > 700 ? '' : typed.current.text) + e.key.toLowerCase(), at: now };
          const hit = options.findIndex((o) => o.label.toLowerCase().startsWith(typed.current.text));
          if (hit >= 0) {
            if (open) setActive(hit);
            else onChange(options[hit].value);
          }
        }
    }
  };

  return (
    <div className={cx('bk-select', open && 'is-open')} ref={root}>
      <button
        type="button"
        id={id}
        className="bk-select__btn"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        aria-label={ariaLabel}
        aria-activedescendant={open ? `${uid}-opt-${active}` : undefined}
        disabled={disabled}
        onClick={() => (open ? close() : openMenu())}
        onKeyDown={onKeyDown}
      >
        {selected?.color && <span className="bk-dot bk-dot--sm" style={{ background: selected.color }} />}
        <span className={cx('bk-select__value', !value && 'is-placeholder')}>{selected?.label}</span>
        <svg className="bk-select__chev" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>

      {open && (
        <ul className="bk-select__list" id={listId} role="listbox" ref={listRef} tabIndex={-1}>
          {options.map((o, i) => (
            <li
              key={o.value}
              id={`${uid}-opt-${i}`}
              role="option"
              aria-selected={o.value === value}
              className={cx('bk-select__opt', i === active && 'is-active', o.value === value && 'is-selected')}
              onPointerEnter={() => setActive(i)}
              onPointerDown={(e) => e.preventDefault()}
              onClick={() => choose(i)}
            >
              {o.color ? <span className="bk-dot bk-dot--sm" style={{ background: o.color }} /> : <span className="bk-select__nodot" />}
              <span className="bk-select__label">{o.label}</span>
              {o.value === value && <Icon name="check" size={14} stroke={2.5} />}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
