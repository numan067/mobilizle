import { useEffect, useMemo, useState } from 'react';
import { Menu, X } from 'lucide-react';
import type { User } from 'firebase/auth';
import { onAuthStateChanged } from 'firebase/auth';
import { collection, doc, limit, onSnapshot, orderBy, query } from 'firebase/firestore';
import type { Channel } from './types/tv';
import { INITIAL_CHANNELS } from './data/channels';
import { buildDefaultSchedule, getCurrentAndNextProgram } from './utils/m3uParser';
import { HlsPlayer } from './components/HlsPlayer';
import { ChannelDropdown } from './components/ChannelDropdown';
import { MemberPanel, type MemberProfile } from './components/MemberPanel';
import { ImportModal } from './components/ImportModal';
import mobilizleMark from './assets/images/mobilizle-mark.png';
import {
  auth,
  BOOTSTRAPPED_ADMIN_EMAIL,
  db,
  handleFirestoreError,
  OperationType,
} from './firebase';

const STORAGE_KEYS = {
  favorites: 'mobilizle_favorites_v1',
  customChannels: 'mobilizle_custom_channels_v1',
  lastChannelId: 'mobilizle_last_channel_v1',
};

function readStorage<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function App() {
  // Firebase Auth & Membership State
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState<boolean>(false);
  const [memberProfile, setMemberProfile] = useState<MemberProfile | null>(null);
  const [isDbAdmin, setIsDbAdmin] = useState<boolean>(false);
  const [memberChannels, setMemberChannels] = useState<Channel[]>([]);

  // Local channel & UI state
  const [customChannels, setCustomChannels] = useState<Channel[]>(() =>
    readStorage<Channel[]>(STORAGE_KEYS.customChannels, [])
  );
  const [favorites, setFavorites] = useState<string[]>(() =>
    readStorage<string[]>(STORAGE_KEYS.favorites, ['trt-1', 'atv', 'now-tv', 'show-tv', 'trt-haber'])
  );
  const [activeChannelId, setActiveChannelId] = useState<string>(() =>
    readStorage<string>(STORAGE_KEYS.lastChannelId, 'trt-1') || 'trt-1'
  );
  const [secondaryChannelId, setSecondaryChannelId] = useState<string>('trt-haber');
  const [multiviewActive, setMultiviewActive] = useState<boolean>(false);
  const [audioFocusSlot, setAudioFocusSlot] = useState<1 | 2>(1);

  const [openDropdown, setOpenDropdown] = useState<'kanallar' | 'favoriler' | null>(null);
  const [panelOpen, setPanelOpen] = useState<boolean>(false);
  const [importOpen, setImportOpen] = useState<boolean>(false);
  const [playbackStarted, setPlaybackStarted] = useState<boolean>(false);

  // Live clock for subtle channel broadcast flow bar
  const [now, setNow] = useState<Date>(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 30000);
    return () => window.clearInterval(timer);
  }, []);

  // Auth listener
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setAuthReady(true);
      if (!firebaseUser) {
        setMemberProfile(null);
        setIsDbAdmin(false);
        setMemberChannels([]);
      }
    });
    return unsubscribe;
  }, []);

  const isBootstrappedAdmin = Boolean(
    user?.emailVerified && user.email?.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL
  );
  const isAdmin = isBootstrappedAdmin || isDbAdmin;
  const uid = user?.uid ?? null;

  // Check /admins/{uid} when signed in
  useEffect(() => {
    if (!authReady || !uid || isBootstrappedAdmin) return;
    const unsubscribe = onSnapshot(
      doc(db, 'admins', uid),
      (snap) => {
        setIsDbAdmin(snap.exists());
      },
      () => {
        setIsDbAdmin(false);
      }
    );
    return unsubscribe;
  }, [authReady, uid, isBootstrappedAdmin]);

  // Subscribe to own /members/{uid} document
  useEffect(() => {
    if (!authReady || !uid) return;
    const path = `members/${uid}`;
    const unsubscribe = onSnapshot(
      doc(db, 'members', uid),
      (snap) => {
        if (!snap.exists()) {
          setMemberProfile(null);
          return;
        }
        const data = snap.data();
        setMemberProfile({
          uid: String(data.uid || uid),
          firstName: String(data.firstName || ''),
          lastName: String(data.lastName || ''),
          email: String(data.email || ''),
          status: (data.status as MemberProfile['status']) || 'pending',
          role: (data.role as MemberProfile['role']) || 'member',
        });
      },
      (error) => {
        try {
          handleFirestoreError(error, OperationType.GET, path);
        } catch {
          setMemberProfile(null);
        }
      }
    );
    return unsubscribe;
  }, [authReady, uid]);

  const canAccessMemberChannels = Boolean(
    authReady && user?.emailVerified && (isAdmin || memberProfile?.status === 'approved')
  );

  // Subscribe to /memberChannels ONLY when approved member or admin
  useEffect(() => {
    if (!canAccessMemberChannels) {
      setMemberChannels([]);
      return;
    }
    const q = query(collection(db, 'memberChannels'), orderBy('createdAt', 'desc'), limit(50));
    const unsubscribe = onSnapshot(
      q,
      (snap) => {
        const items: Channel[] = snap.docs.map((d, idx) => {
          const data = d.data();
          const name = String(data.name || 'Özel Yayın');
          return {
            id: String(data.id || d.id),
            number: String(idx + 1).padStart(2, '0'),
            name,
            shortCode: String(data.shortCode || 'VIP'),
            category: 'Spor',
            streamUrl: String(data.streamUrl || ''),
            language: 'TR',
            resolution: String(data.resolution || '1080p'),
            broadcaster: String(data.broadcaster || 'Üye Özel'),
            description: `${name} canlı yayını.`,
            accentHex: '#F59E0B',
            preferProxy: Boolean(data.preferProxy),
            schedule: buildDefaultSchedule('Spor', name),
          };
        });
        setMemberChannels(items);
      },
      (error) => {
        try {
          handleFirestoreError(error, OperationType.LIST, 'memberChannels');
        } catch {
          setMemberChannels([]);
        }
      }
    );
    return unsubscribe;
  }, [canAccessMemberChannels]);

  // Merge unlocked member channels + public channels + local custom channels
  const channels = useMemo<Channel[]>(() => {
    const merged: Channel[] = [];
    const seenUrls = new Set<string>();
    const pushUnique = (list: Channel[]) => {
      for (const ch of list) {
        if (!ch.streamUrl || seenUrls.has(ch.streamUrl)) continue;
        seenUrls.add(ch.streamUrl);
        merged.push(ch);
      }
    };
    pushUnique(memberChannels);
    pushUnique(INITIAL_CHANNELS);
    pushUnique(customChannels);
    return merged.map((c, idx) => ({
      ...c,
      number: String(idx + 1).padStart(2, '0'),
    }));
  }, [memberChannels, customChannels]);

  // Persist local preferences
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.favorites, JSON.stringify(favorites));
    } catch {
      // ignore
    }
  }, [favorites]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.customChannels, JSON.stringify(customChannels));
    } catch {
      // ignore
    }
  }, [customChannels]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.lastChannelId, JSON.stringify(activeChannelId));
    } catch {
      // ignore
    }
  }, [activeChannelId]);

  const activeChannel = useMemo(
    () => channels.find((c) => c.id === activeChannelId) ?? channels[0],
    [channels, activeChannelId]
  );

  const secondaryChannel = useMemo(
    () =>
      channels.find((c) => c.id === secondaryChannelId) ??
      channels.find((c) => c.id !== activeChannel.id) ??
      channels[0],
    [channels, secondaryChannelId, activeChannel.id]
  );

  const selectAndPlayChannel = (channelId: string) => {
    setActiveChannelId(channelId);
    setPlaybackStarted(true);
  };

  const handlePrevNext = (direction: -1 | 1) => {
    const idx = channels.findIndex((c) => c.id === activeChannel.id);
    if (idx === -1) return;
    const nextIdx = (idx + direction + channels.length) % channels.length;
    selectAndPlayChannel(channels[nextIdx].id);
  };

  const toggleFavorite = (channelId: string) => {
    setFavorites((prev) =>
      prev.includes(channelId) ? prev.filter((id) => id !== channelId) : [...prev, channelId]
    );
  };

  const handleAddChannels = (newItems: Channel[], autoPlayFirst: boolean) => {
    setCustomChannels((prev) => {
      const existingUrls = new Set([...INITIAL_CHANNELS, ...prev].map((c) => c.streamUrl));
      const fresh = newItems.filter((item) => !existingUrls.has(item.streamUrl));
      return [...prev, ...fresh];
    });
    if (autoPlayFirst && newItems[0]) {
      selectAndPlayChannel(newItems[0].id);
    }
  };

  const activeProgram = getCurrentAndNextProgram(activeChannel, now);

  return (
    <div className="h-dvh w-screen overflow-hidden bg-[#08090C] text-[#F4F5F7] flex flex-col">
      {/* Compact 3-Zone Top Bar — Zero Scrolling */}
      <header className="h-14 shrink-0 z-30 bg-[#08090C] border-b border-white/[0.08]">
        <div className="h-full max-w-[1440px] mx-auto px-4 sm:px-6 flex items-center justify-between gap-6">
          {/* Zone 1: Brand Logo & Wordmark */}
          <div className="flex items-center gap-2.5 shrink-0 select-none">
            <img
              src={mobilizleMark}
              alt="Mobilizle TV logosu"
              className="w-8 h-8 rounded-lg bg-white p-0.5 object-contain shrink-0"
            />
            <span className="font-display text-base sm:text-lg font-bold tracking-tight text-white whitespace-nowrap">
              Mobilizle TV
            </span>
          </div>

          {/* Zone 2: Excel-Style Downward Dropdowns (No popup, no separate screen) */}
          <nav aria-label="Kanal seçimi" className="flex items-center gap-6">
            <ChannelDropdown
              label="Kanallar"
              channels={channels}
              activeChannelId={activeChannel.id}
              favorites={favorites}
              open={openDropdown === 'kanallar'}
              onToggleOpen={() =>
                setOpenDropdown((prev) => (prev === 'kanallar' ? null : 'kanallar'))
              }
              onClose={() => setOpenDropdown(null)}
              onSelectChannel={(ch) => selectAndPlayChannel(ch.id)}
              onToggleFavorite={toggleFavorite}
            />

            <ChannelDropdown
              label="Favoriler"
              channels={channels}
              activeChannelId={activeChannel.id}
              favorites={favorites}
              favoritesOnly
              open={openDropdown === 'favoriler'}
              onToggleOpen={() =>
                setOpenDropdown((prev) => (prev === 'favoriler' ? null : 'favoriler'))
              }
              onClose={() => setOpenDropdown(null)}
              onSelectChannel={(ch) => selectAndPlayChannel(ch.id)}
              onToggleFavorite={toggleFavorite}
            />
          </nav>

          {/* Zone 3: Top-Right 3-Line Menu Button for Membership & Approval Panel */}
          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={() => {
                setOpenDropdown(null);
                setPanelOpen(true);
              }}
              aria-label="Üyelik ve yönetim panelini aç"
              className="p-2 text-white/80 hover:text-white hover:bg-white/[0.08] rounded-lg transition-colors cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Viewport Stage — Locked to Remaining Height (Zero Page Scroll) */}
      <main className="flex-1 min-h-0 w-full max-w-[1440px] mx-auto px-3 sm:px-6 pt-2.5 pb-2.5 flex flex-col overflow-hidden">
        {/* Subtle Upper Site Description Strip */}
        <p className="shrink-0 text-center text-[11px] sm:text-xs text-white/50 pb-2 mb-1 border-b border-white/[0.06] truncate">
          Mobilizle TV — Türkiye’nin canlı televizyon kanallarını tek ekranda, kesintisiz ve sade arayüzle izleyin.
        </p>

        {multiviewActive ? (
          <div className="flex-1 min-h-0 flex flex-col gap-2 overflow-hidden">
            <div className="shrink-0 flex items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-2 text-white/65">
                <span className="font-medium text-white">Çoklu Ekran</span>
                <span aria-hidden="true">·</span>
                <label className="inline-flex items-center gap-1.5">
                  <span>2. Ekran:</span>
                  <select
                    value={secondaryChannel.id}
                    onChange={(e) => setSecondaryChannelId(e.target.value)}
                    className="px-2 py-1 text-xs text-white bg-[#111318] border border-white/[0.12] rounded focus:outline-none"
                  >
                    {channels.map((c) => (
                      <option key={c.id} value={c.id} className="bg-[#111318]">
                        {c.number} · {c.name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <button
                type="button"
                onClick={() => setMultiviewActive(false)}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs text-white bg-white/[0.09] hover:bg-white/[0.16] rounded transition-colors cursor-pointer whitespace-nowrap"
              >
                <X className="w-3.5 h-3.5" />
                Tek Ekran
              </button>
            </div>

            <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-2 gap-3 items-center">
              <HlsPlayer
                channel={activeChannel}
                isFavorite={favorites.includes(activeChannel.id)}
                onToggleFavorite={toggleFavorite}
                autoPlay={playbackStarted}
                onPlaybackStart={() => setPlaybackStarted(true)}
                compact
                slotLabel="Ekran 1"
                isAudioFocused={audioFocusSlot === 1}
                onRequestAudioFocus={() => setAudioFocusSlot(1)}
              />
              <HlsPlayer
                channel={secondaryChannel}
                isFavorite={favorites.includes(secondaryChannel.id)}
                onToggleFavorite={toggleFavorite}
                autoPlay={playbackStarted}
                onPlaybackStart={() => setPlaybackStarted(true)}
                compact
                mutedByDefault
                slotLabel="Ekran 2"
                isAudioFocused={audioFocusSlot === 2}
                onRequestAudioFocus={() => setAudioFocusSlot(2)}
              />
            </div>
          </div>
        ) : (
          <div className="flex-1 min-h-0 flex items-center justify-center overflow-hidden">
            <HlsPlayer
              channel={activeChannel}
              isFavorite={favorites.includes(activeChannel.id)}
              onToggleFavorite={toggleFavorite}
              autoPlay={playbackStarted}
              onPlaybackStart={() => setPlaybackStarted(true)}
              onPrevChannel={() => handlePrevNext(-1)}
              onNextChannel={() => handlePrevNext(1)}
              multiviewActive={multiviewActive}
              onToggleMultiview={() => setMultiviewActive((m) => !m)}
            />
          </div>
        )}

        {/* Small-Text Broadcast Flow Strip Right Below Live Video */}
        <div className="shrink-0 mt-2.5 pt-2 border-t border-white/[0.07] flex items-center justify-between gap-4 text-[11px] text-white/55 overflow-hidden">
          <div className="flex items-center gap-2 min-w-0 truncate">
            <span className="font-mono-tabular text-white/85 font-medium shrink-0">
              {activeChannel.number} · {activeChannel.name}
            </span>
            <span aria-hidden="true" className="text-white/25">
              ·
            </span>
            <span className="truncate text-white/70">
              Şu an: {activeProgram.current.title}
            </span>
            <span className="font-mono-tabular text-white/40 hidden sm:inline shrink-0">
              ({activeProgram.currentRange})
            </span>
            <span aria-hidden="true" className="text-white/25 hidden md:inline">
              ·
            </span>
            <span className="truncate text-white/45 hidden md:inline">
              Sıradaki: {activeProgram.next.title} ({activeProgram.nextRange.split('–')[0].trim()})
            </span>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <div
              className="w-16 sm:w-24 h-1 bg-white/[0.1] rounded-full overflow-hidden hidden sm:block"
              title={`Program ilerlemesi %${activeProgram.progress}`}
            >
              <div
                className="h-full bg-[#E11D48] rounded-full"
                style={{ width: `${activeProgram.progress}%` }}
              />
            </div>
            <span className="font-mono-tabular text-[10px] text-white/40">
              {activeChannel.resolution}
            </span>
          </div>
        </div>
      </main>

      {/* Top-Right 3-Line Menu: Membership & Admin Approval Panel */}
      <MemberPanel
        open={panelOpen}
        onClose={() => setPanelOpen(false)}
        user={user}
        authReady={authReady}
        memberProfile={memberProfile}
        isAdmin={isAdmin}
        memberChannels={memberChannels}
        onSelectChannel={(ch) => selectAndPlayChannel(ch.id)}
        onOpenImportModal={() => setImportOpen(true)}
      />

      {/* Personal M3U / Stream Import Modal (accessible from Panel) */}
      <ImportModal
        open={importOpen}
        existingCount={channels.length}
        onClose={() => setImportOpen(false)}
        onAddChannels={handleAddChannels}
      />
    </div>
  );
}

export default App;
