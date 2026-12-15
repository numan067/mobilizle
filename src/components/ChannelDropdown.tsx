import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, Search, Star, Check, Lock } from 'lucide-react';
import type { Channel } from '../types/tv';

interface ChannelDropdownProps {
  label: string;
  channels: Channel[];
  activeChannelId: string;
  favorites: string[];
  favoritesOnly?: boolean;
  onSelectChannel: (channel: Channel) => void;
  onToggleFavorite: (channelId: string) => void;
  open: boolean;
  onToggleOpen: () => void;
  onClose: () => void;
}

export const ChannelDropdown: React.FC<ChannelDropdownProps> = ({
  label,
  channels,
  activeChannelId,
  favorites,
  favoritesOnly = false,
  onSelectChannel,
  onToggleFavorite,
  open,
  onToggleOpen,
  onClose,
}) => {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const activeRowRef = useRef<HTMLDivElement | null>(null);
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (!open) {
      setQuery('');
      return;
    }

    const handleClickOutside = (e: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        onClose();
      }
    };

    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEscape);

    const raf = window.requestAnimationFrame(() => {
      // Only auto-focus search input on desktop pointer devices so mobile screens don't zoom or jump
      if (window.matchMedia('(pointer: fine)').matches) {
        inputRef.current?.focus();
      }
      activeRowRef.current?.scrollIntoView({ block: 'nearest' });
    });

    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEscape);
      window.cancelAnimationFrame(raf);
    };
  }, [open, onClose]);

  const filtered = channels.filter((ch) => {
    if (favoritesOnly && !favorites.includes(ch.id)) return false;
    const q = query.trim().toLocaleLowerCase('tr-TR');
    if (!q) return true;
    return (
      ch.name.toLocaleLowerCase('tr-TR').includes(q) ||
      ch.number.includes(q) ||
      ch.broadcaster.toLocaleLowerCase('tr-TR').includes(q)
    );
  });

  return (
    <div ref={wrapperRef} className="relative">
      <button
        type="button"
        onClick={onToggleOpen}
        aria-expanded={open}
        aria-haspopup="listbox"
        className={`inline-flex items-center gap-1.5 py-1 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer border-b-2 ${
          open
            ? 'text-white border-[#E11D48]'
            : 'text-white/70 border-transparent hover:text-white'
        }`}
      >
        <span>{label}</span>
        <ChevronDown
          className={`w-3.5 h-3.5 transition-transform duration-150 ${open ? 'rotate-180' : ''}`}
        />
      </button>

      {/* Excel-style Downward Dropdown Combobox List — Viewport-Clamped on Mobile */}
      {open && (
        <div
          role="listbox"
          aria-label={label}
          className="fixed inset-x-3 top-14 mt-1 sm:inset-x-auto sm:absolute sm:left-1/2 sm:-translate-x-1/2 sm:top-full sm:mt-2 sm:w-80 bg-[#101218] border border-white/[0.15] rounded-lg shadow-2xl z-50 overflow-hidden"
        >
          {/* Compact Excel Filter Bar */}
          <div className="p-2 border-b border-white/[0.08] bg-[#0B0D12]">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-white/40 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Ara..."
                aria-label={`${label} içinde ara`}
                className="w-full pl-8 pr-2.5 py-1.5 text-base sm:text-xs text-white bg-[#141720] border border-white/[0.1] rounded placeholder:text-white/35 focus:outline-none focus:border-white/30"
              />
            </div>
          </div>

          {/* Crisp Single-Line Rows */}
          <div className="max-h-[58vh] overflow-y-auto divide-y divide-white/[0.04]">
            {filtered.length === 0 ? (
              <div className="px-3 py-6 text-center text-xs text-white/45">
                {favoritesOnly ? 'Favori kanal bulunmuyor.' : 'Kanal bulunamadı.'}
              </div>
            ) : (
              filtered.map((ch) => {
                const isActive = ch.id === activeChannelId;
                const isFav = favorites.includes(ch.id);
                const isMemberOnly = ch.broadcaster === 'Üye Özel';

                return (
                  <div
                    key={ch.id}
                    ref={isActive ? activeRowRef : null}
                    role="option"
                    aria-selected={isActive}
                    className={`flex items-center justify-between gap-2 px-2.5 py-1.5 text-xs transition-colors ${
                      isActive
                        ? 'bg-[#E11D48]/18 text-white'
                        : 'text-white/85 hover:bg-white/[0.06] hover:text-white'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onSelectChannel(ch);
                        onClose();
                      }}
                      className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer py-0.5"
                    >
                      <span className="font-mono-tabular text-[11px] text-white/40 w-5 shrink-0">
                        {ch.number}
                      </span>
                      <span
                        className="w-1.5 h-3.5 rounded-xs shrink-0"
                        style={{ backgroundColor: ch.accentHex }}
                        aria-hidden="true"
                      />
                      <span className={`truncate ${isActive ? 'font-semibold' : 'font-normal'}`}>
                        {ch.name}
                      </span>
                      {isMemberOnly && (
                        <Lock className="w-3 h-3 text-amber-400/80 shrink-0" aria-label="Üye özel" />
                      )}
                      {isActive && <Check className="w-3.5 h-3.5 text-[#FB7185] shrink-0 ml-auto" />}
                    </button>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleFavorite(ch.id);
                      }}
                      aria-label={isFav ? 'Favorilerden çıkar' : 'Favorilere ekle'}
                      className={`p-1 rounded transition-colors cursor-pointer shrink-0 ${
                        isFav ? 'text-[#FB7185]' : 'text-white/25 hover:text-white/80'
                      }`}
                    >
                      <Star className={`w-3 h-3 ${isFav ? 'fill-current' : ''}`} />
                    </button>
                  </div>
                );
              })
            )}
          </div>

          {/* Compact Count Footer */}
          <div className="px-3 py-1.5 border-t border-white/[0.08] bg-[#0B0D12] flex items-center justify-between text-[11px] text-white/45 font-mono-tabular">
            <span>{filtered.length} kanal</span>
            <span>ESC kapat</span>
          </div>
        </div>
      )}
    </div>
  );
};
