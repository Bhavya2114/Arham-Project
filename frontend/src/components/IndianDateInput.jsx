import React, { useState, useEffect, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { FaCalendarAlt } from 'react-icons/fa';
import { LuChevronLeft, LuChevronRight, LuChevronsLeft, LuChevronsRight } from 'react-icons/lu';
import {
  formatDateIndian,
  formatDateForApi,
  isValidIndianDate,
  isValidIsoDate,
} from '../utils/dateUtils';

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];
const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
const CAL_WIDTH = 288;
const CAL_HEIGHT = 340;
const GAP = 6;
const EDGE = 8;

const pad = (n) => String(n).padStart(2, '0');
const toIso = (y, m, d) => `${y}-${pad(m + 1)}-${pad(d)}`;
const todayIso = () => {
  const t = new Date();
  return toIso(t.getFullYear(), t.getMonth(), t.getDate());
};
const ymOf = (iso) => ({ y: Number(iso.slice(0, 4)), m: Number(iso.slice(5, 7)) - 1 });

/**
 * IndianDateInput component
 *
 * Guarantees visual DD/MM/YYYY format regardless of browser/OS locale.
 * - Visible text input displays DD/MM/YYYY (e.g. 17/09/2026).
 * - The calendar icon opens our own month calendar (one month at a time, the month name always
 *   matches the days shown; the browser's own picker scrolled days without changing the month).
 * - Allows typing in DD/MM/YYYY format with validation.
 * - min / max (YYYY-MM-DD) grey out days outside the range and are checked when typing.
 * - Value passed to parent onChange is strictly API-standard ISO (YYYY-MM-DD).
 */
const IndianDateInput = ({
  id,
  name,
  label,
  value, // ISO format: 'YYYY-MM-DD'
  onChange, // receives 'YYYY-MM-DD' or ''
  min, // ISO format: 'YYYY-MM-DD'
  max, // ISO format: 'YYYY-MM-DD'
  disabled = false,
  error = '',
  placeholder = 'DD/MM/YYYY',
  className = '',
  ariaLabel,
}) => {
  const [textValue, setTextValue] = useState(() => (value ? formatDateIndian(value) : ''));
  const [localError, setLocalError] = useState('');
  const [open, setOpen] = useState(false);
  const [view, setView] = useState(() => ymOf(isValidIsoDate(value) ? value : todayIso()));
  const [pos, setPos] = useState(null);
  const rootRef = useRef(null);
  const calRef = useRef(null);

  const minIso = isValidIsoDate(min) ? min : '';
  const maxIso = isValidIsoDate(max) ? max : '';
  const outOfRange = (iso) => (minIso && iso < minIso) || (maxIso && iso > maxIso);
  const rangeError = (iso) => {
    if (minIso && iso < minIso) return `Date can't be before ${formatDateIndian(minIso)}.`;
    if (maxIso && iso > maxIso) return `Date can't be after ${formatDateIndian(maxIso)}.`;
    return '';
  };

  // Synchronize display text when parent value prop changes externally
  useEffect(() => {
    if (value && isValidIsoDate(value)) {
      const formatted = formatDateIndian(value);
      if (formatDateForApi(textValue) !== value) {
        setTextValue(formatted);
        setLocalError('');
      }
    } else if (!value && textValue && isValidIndianDate(textValue)) {
      setTextValue('');
      setLocalError('');
    }
  }, [value]);

  const handleTextChange = (e) => {
    const raw = e.target.value;
    setTextValue(raw);

    const trimmed = raw.trim();
    if (!trimmed) {
      setLocalError('');
      onChange('');
      return;
    }

    if (isValidIndianDate(trimmed)) {
      const iso = formatDateForApi(trimmed);
      setLocalError(rangeError(iso));
      onChange(iso);
    } else {
      // Incomplete or invalid date while typing: do not leave stale valid ISO in parent
      onChange('');
    }
  };

  const handleBlur = () => {
    const trimmed = textValue.trim();
    if (!trimmed) {
      setLocalError('');
      onChange('');
      return;
    }

    if (isValidIndianDate(trimmed)) {
      const iso = formatDateForApi(trimmed);
      setTextValue(formatDateIndian(iso)); // standardize padding e.g. 1/9/2026 -> 01/09/2026
      setLocalError(rangeError(iso));
      onChange(iso);
    } else {
      setLocalError('Please enter a valid date in DD/MM/YYYY format.');
      onChange('');
    }
  };

  const pick = (iso) => {
    if (outOfRange(iso)) return;
    setTextValue(formatDateIndian(iso));
    setLocalError('');
    onChange(iso);
    setOpen(false);
  };

  const toggleCalendar = () => {
    if (disabled) return;
    if (!open) {
      const base = isValidIsoDate(value) ? value : minIso && todayIso() < minIso ? minIso : todayIso();
      setView(ymOf(base));
    }
    setOpen((o) => !o);
  };

  const shiftMonth = (delta) =>
    setView(({ y, m }) => {
      const d = new Date(y, m + delta, 1);
      return { y: d.getFullYear(), m: d.getMonth() };
    });

  // Place the calendar under the field (or above it when there's no room), drawn in a portal
  // so a popup or scroll box can't clip it
  useLayoutEffect(() => {
    if (!open) {
      setPos(null);
      return undefined;
    }
    const place = () => {
      const el = rootRef.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const below = window.innerHeight - r.bottom - GAP - EDGE;
      const up = below < CAL_HEIGHT && r.top - GAP - EDGE > below;
      setPos({
        left: Math.max(EDGE, Math.min(r.right - CAL_WIDTH, window.innerWidth - CAL_WIDTH - EDGE)),
        top: up ? undefined : r.bottom + GAP,
        bottom: up ? window.innerHeight - r.top + GAP : undefined,
      });
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open]);

  // Close when clicking outside or pressing Escape
  useEffect(() => {
    if (!open) return undefined;
    const handleClick = (e) => {
      if (rootRef.current?.contains(e.target) || calRef.current?.contains(e.target)) return;
      setOpen(false);
    };
    const handleKey = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClick);
    document.addEventListener('keydown', handleKey, true);
    return () => {
      document.removeEventListener('mousedown', handleClick);
      document.removeEventListener('keydown', handleKey, true);
    };
  }, [open]);

  const displayError = error || localError;

  // Days of the shown month, padded with the end of the previous month and the start of the next
  const firstDow = new Date(view.y, view.m, 1).getDay();
  const daysInMonth = new Date(view.y, view.m + 1, 0).getDate();
  const cells = [];
  for (let i = firstDow; i > 0; i -= 1) {
    const d = new Date(view.y, view.m, 1 - i);
    cells.push({ iso: toIso(d.getFullYear(), d.getMonth(), d.getDate()), day: d.getDate(), inMonth: false });
  }
  for (let d = 1; d <= daysInMonth; d += 1) cells.push({ iso: toIso(view.y, view.m, d), day: d, inMonth: true });
  while (cells.length % 7 !== 0 || cells.length < 42) {
    const d = new Date(view.y, view.m + 1, cells.length - firstDow - daysInMonth + 1);
    cells.push({ iso: toIso(d.getFullYear(), d.getMonth(), d.getDate()), day: d.getDate(), inMonth: false });
  }
  const today = todayIso();
  const selectedIso = isValidIsoDate(value) ? value : '';
  const navBtn =
    'w-7 h-7 rounded-lg flex items-center justify-center text-[#908C84] hover:text-[#F4F1EA] hover:bg-[#25262B] transition-colors cursor-pointer';

  return (
    <div className="w-full space-y-1" ref={rootRef}>
      <div className="relative flex items-center">
        <input
          id={id}
          name={name || id}
          type="text"
          value={textValue}
          onChange={handleTextChange}
          onBlur={handleBlur}
          disabled={disabled}
          placeholder={placeholder}
          maxLength={10}
          autoComplete="off"
          className={`w-full px-3 py-2 pr-10 border rounded-xl text-xs font-semibold focus:outline-none transition-all ${
            displayError
              ? 'border-rose-300 focus:border-rose-500 bg-rose-50/20 text-rose-900'
              : 'border-gray-200 focus:border-emerald-500 bg-gray-50/50 text-slate-900'
          } ${className}`}
          aria-label={ariaLabel || label || 'Date input DD/MM/YYYY'}
        />

        {/* Calendar trigger */}
        <button
          type="button"
          onClick={toggleCalendar}
          disabled={disabled}
          className={`absolute right-2.5 top-1/2 -translate-y-1/2 flex items-center justify-center w-6 h-6 transition-colors cursor-pointer disabled:cursor-not-allowed ${
            open ? 'text-[#FFC14D]' : 'text-slate-400 hover:text-emerald-600'
          }`}
          title="Open calendar"
          aria-label={label ? `Select ${label}` : 'Select date'}
        >
          <FaCalendarAlt className="text-sm pointer-events-none" />
        </button>
      </div>

      {displayError && (
        <p className="text-[11px] text-rose-600 font-medium px-1">
          {displayError}
        </p>
      )}

      {open && pos && createPortal(
        <div
          ref={calRef}
          className="fixed z-[10000] rounded-xl border border-[#2A2B30] bg-[#1A1B1E] shadow-xl shadow-black/40 p-3 select-none"
          style={{ left: pos.left, top: pos.top, bottom: pos.bottom, width: CAL_WIDTH }}
        >
          {/* Month header: the name always matches the days below */}
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center">
              <button type="button" className={navBtn} onClick={() => shiftMonth(-12)} title="Previous year">
                <LuChevronsLeft />
              </button>
              <button type="button" className={navBtn} onClick={() => shiftMonth(-1)} title="Previous month">
                <LuChevronLeft />
              </button>
            </div>
            <span className="text-sm font-semibold text-[#F4F1EA]">
              {MONTHS[view.m]} {view.y}
            </span>
            <div className="flex items-center">
              <button type="button" className={navBtn} onClick={() => shiftMonth(1)} title="Next month">
                <LuChevronRight />
              </button>
              <button type="button" className={navBtn} onClick={() => shiftMonth(12)} title="Next year">
                <LuChevronsRight />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-7 gap-0.5 text-center">
            {WEEKDAYS.map((w) => (
              <span key={w} className="text-[10px] text-[#75716A] py-1">{w}</span>
            ))}
            {cells.map((c) => {
              const blocked = outOfRange(c.iso);
              const isSelected = c.iso === selectedIso;
              const isToday = c.iso === today;
              return (
                <button
                  key={c.iso}
                  type="button"
                  disabled={blocked}
                  onClick={() => pick(c.iso)}
                  className={`h-8 rounded-lg text-xs transition-colors ${
                    isSelected
                      ? 'bg-[#FFB82E] text-[#1A1B1E] font-semibold'
                      : blocked
                        ? 'text-[#4A4842] cursor-not-allowed'
                        : `${c.inMonth ? 'text-[#D8D4CC]' : 'text-[#5E5B55]'} hover:bg-[#25262B] cursor-pointer ${
                            isToday ? 'border border-[#FFB82E]/50' : ''
                          }`
                  }`}
                >
                  {c.day}
                </button>
              );
            })}
          </div>

          <div className="flex items-center justify-between mt-2 pt-2 border-t border-[#2A2B30] text-xs">
            <button
              type="button"
              className="px-2 py-1 rounded-md text-[#908C84] hover:text-[#F4F1EA] cursor-pointer"
              onClick={() => {
                setTextValue('');
                setLocalError('');
                onChange('');
                setOpen(false);
              }}
            >
              Clear
            </button>
            <button
              type="button"
              disabled={outOfRange(today)}
              className="px-2 py-1 rounded-md text-[#FFC14D] hover:bg-[#FFB82E]/10 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              onClick={() => pick(today)}
            >
              Today
            </button>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
};

export default IndianDateInput;
