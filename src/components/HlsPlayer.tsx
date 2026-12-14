import React, { useEffect, useRef, useState, useCallback } from 'react';
import Hls from 'hls.js';
import {
  Play,
  Pause,
  Volume2,
  VolumeX,
  Maximize,
  Minimize,
  PictureInPicture2,
  SkipBack,
  SkipForward,
  RefreshCw,
  SlidersHorizontal,
  Radio,
  Columns2,
  RectangleHorizontal,
  ShieldAlert,
  Star,
} from 'lucide-react';
import type { Channel, QualityLevel, StreamState } from '../types/tv';
import { STAGE_BACKDROP_IMG } from '../data/channels';
import { getCurrentAndNextProgram } from '../utils/m3uParser';
import { ChannelMark } from './ChannelMark';

let proxyCheckPromise: Promise<boolean> | null = null;
function detectProxyAvailable(): Promise<boolean> {
  if (!proxyCheckPromise) {
    proxyCheckPromise = fetch('/api/health', { cache: 'no-store' })
      .then(async (res) => {
        if (!res.ok) return false;
        const ct = res.headers.get('content-type') || '';
        if (!ct.includes('application/json')) return false;
        const data = (await res.json()) as { ok?: boolean };
        return Boolean(data?.ok);
      })
      .catch(() => false);
  }
  return proxyCheckPromise;
}

interface HlsPlayerProps {
  channel: Channel;
  isFavorite: boolean;
  onToggleFavorite: (channelId: string) => void;
  onPrevChannel?: () => void;
  onNextChannel?: () => void;
  theaterMode?: boolean;
  onToggleTheater?: () => void;
  multiviewActive?: boolean;
  onToggleMultiview?: () => void;
  compact?: boolean;
  mutedByDefault?: boolean;
  slotLabel?: string;
  isAudioFocused?: boolean;
  onRequestAudioFocus?: () => void;
}

export const HlsPlayer: React.FC<HlsPlayerProps> = ({
  channel,
  isFavorite,
  onToggleFavorite,
  onPrevChannel,
  onNextChannel,
  theaterMode = false,
  onToggleTheater,
  multiviewActive = false,
  onToggleMultiview,
  compact = false,
  mutedByDefault = false,
  slotLabel,
  isAudioFocused = true,
  onRequestAudioFocus,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const hlsRef = useRef<Hls | null>(null);
  const hideTimerRef = useRef<number | null>(null);

  const [streamState, setStreamState] = useState<StreamState>('loading');
  const [errorMessage, setErrorMessage] = useState<string>('');
  const [proxyAvailable, setProxyAvailable] = useState<boolean>(false);
  const [useProxy, setUseProxy] = useState<boolean>(false);
  const [retryToken, setRetryToken] = useState<number>(0);

  useEffect(() => {
    let active = true;
    detectProxyAvailable().then((ok) => {
      if (!active) return;
      setProxyAvailable(ok);
      if (ok && channel.preferProxy) {
        setUseProxy(true);
      }
    });
    return () => {
      active = false;
    };
  }, [channel.preferProxy]);

  const [isMuted, setIsMuted] = useState<boolean>(mutedByDefault);
  const [volume, setVolume] = useState<number>(() => {
    try {
      const saved = localStorage.getItem('mobilizle_volume');
      if (saved !== null) {
        const parsed = Number(saved);
        if (!Number.isNaN(parsed) && parsed >= 0 && parsed <= 1) return parsed;
      }
    } catch {
      // ignore storage errors
    }
    return 0.85;
  });

  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [controlsVisible, setControlsVisible] = useState<boolean>(true);
  const [levels, setLevels] = useState<QualityLevel[]>([]);
  const [selectedLevel, setSelectedLevel] = useState<number>(-1);
  const [activeResolution, setActiveResolution] = useState<string>(channel.resolution);
  const [showQualityMenu, setShowQualityMenu] = useState<boolean>(false);

  // Sync proxy reset when channel changes
  useEffect(() => {
    setUseProxy(proxyAvailable && Boolean(channel.preferProxy));
    setErrorMessage('');
    setLevels([]);
    setSelectedLevel(-1);
    setActiveResolution(channel.resolution);
    setShowQualityMenu(false);
  }, [channel.id, channel.preferProxy, channel.resolution, proxyAvailable]);

  // Sync audio focus in multiview
  useEffect(() => {
    if (compact) {
      setIsMuted(!isAudioFocused);
    }
  }, [compact, isAudioFocused]);

  // Apply volume & mute to video element
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.volume = volume;
    video.muted = isMuted;
  }, [volume, isMuted]);

  const scheduleHideControls = useCallback(() => {
    if (hideTimerRef.current) {
      window.clearTimeout(hideTimerRef.current);
    }
    setControlsVisible(true);
    hideTimerRef.current = window.setTimeout(() => {
      if (streamState === 'playing' && !showQualityMenu) {
        setControlsVisible(false);
      }
    }, 3200);
  }, [streamState, showQualityMenu]);

  useEffect(() => {
    return () => {
      if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    };
  }, []);

  // Main HLS playback lifecycle
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    let cancelled = false;
    setStreamState('loading');
    setErrorMessage('');

    const effectiveProxy = useProxy && proxyAvailable;
    const sourceUrl = effectiveProxy
      ? `/api/proxy?url=${encodeURIComponent(channel.streamUrl)}`
      : channel.streamUrl;

    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }

    const attemptAutoPlay = async () => {
      if (cancelled || !video) return;
      try {
        await video.play();
        if (!cancelled) setStreamState('playing');
      } catch {
        // Browser blocked unmuted autoplay — fallback to muted autoplay so live video starts immediately
        if (cancelled || !video) return;
        video.muted = true;
        setIsMuted(true);
        try {
          await video.play();
          if (!cancelled) setStreamState('playing');
        } catch {
          if (!cancelled) setStreamState('paused');
        }
      }
    };

    const isDirectVideo = /\.(mp4|webm|ogg)(\?|$)/i.test(channel.streamUrl);

    if (isDirectVideo) {
      video.src = sourceUrl;
      video.onloadeddata = () => {
        attemptAutoPlay();
      };
      video.onerror = () => {
        if (!cancelled) {
          setStreamState('error');
          setErrorMessage('Video kaynağı yüklenemedi. Proxy modunu deneyebilir veya başka bir kanala geçebilirsiniz.');
        }
      };
      return () => {
        cancelled = true;
        video.removeAttribute('src');
        video.load();
      };
    }

    if (Hls.isSupported()) {
      const hls = new Hls({
        enableWorker: true,
        lowLatencyMode: true,
        backBufferLength: 30,
        maxBufferLength: 20,
        manifestLoadingTimeOut: 12000,
        levelLoadingTimeOut: 12000,
      });

      hlsRef.current = hls;
      hls.loadSource(sourceUrl);
      hls.attachMedia(video);

      hls.on(Hls.Events.MANIFEST_PARSED, (_event, data) => {
        if (cancelled) return;
        const qualityList: QualityLevel[] = data.levels
          .map((lvl, idx) => ({
            index: idx,
            height: lvl.height || 0,
            bitrate: lvl.bitrate || 0,
            label: lvl.height ? `${lvl.height}p` : `${Math.round((lvl.bitrate || 0) / 1000)} kbps`,
          }))
          .sort((a, b) => b.height - a.height || b.bitrate - a.bitrate);

        setLevels(qualityList);
        attemptAutoPlay();
      });

      hls.on(Hls.Events.LEVEL_SWITCHED, (_event, data) => {
        if (cancelled) return;
        const lvl = hls.levels[data.level];
        if (lvl?.height) {
          setActiveResolution(`${lvl.height}p`);
        }
      });

      hls.on(Hls.Events.ERROR, (_event, data) => {
        if (cancelled || !data.fatal) return;

        if (data.type === Hls.ErrorTypes.NETWORK_ERROR && proxyAvailable && !useProxy) {
          // Automatic CORS/network fallback to our server-side HLS proxy
          hls.destroy();
          hlsRef.current = null;
          setUseProxy(true);
          return;
        }

        if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
          hls.recoverMediaError();
          return;
        }

        hls.destroy();
        hlsRef.current = null;
        setStreamState('error');
        setErrorMessage(
          useProxy || !proxyAvailable
            ? 'Yayın kaynağı şu anda yanıt vermiyor veya geçici erişim kısıtlaması bulunuyor.'
            : 'Yayın doğrudan açılamadı. Proxy bağlantısı ile tekrar deneyebilirsiniz.'
        );
      });

      return () => {
        cancelled = true;
        hls.destroy();
        hlsRef.current = null;
      };
    }

    if (video.canPlayType('application/vnd.apple.mpegurl')) {
      video.src = sourceUrl;
      video.onloadedmetadata = () => {
        attemptAutoPlay();
      };
      video.onerror = () => {
        if (cancelled) return;
        if (proxyAvailable && !useProxy) {
          setUseProxy(true);
        } else {
          setStreamState('error');
          setErrorMessage('Yayın kaynağı açılamadı.');
        }
      };
      return () => {
        cancelled = true;
        video.removeAttribute('src');
        video.load();
      };
    }

    setStreamState('error');
    setErrorMessage('Tarayıcınız HLS canlı yayın formatını desteklemiyor.');
    return () => {
      cancelled = true;
    };
  }, [channel.streamUrl, useProxy, proxyAvailable, retryToken]);

  // Listen for native fullscreen state changes
  useEffect(() => {
    const handleFsChange = () => {
      setIsFullscreen(document.fullscreenElement === containerRef.current);
    };
    document.addEventListener('fullscreenchange', handleFsChange);
    return () => document.removeEventListener('fullscreenchange', handleFsChange);
  }, []);

  const togglePlay = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      video
        .play()
        .then(() => setStreamState('playing'))
        .catch(() => setStreamState('paused'));
    } else {
      video.pause();
      setStreamState('paused');
    }
    scheduleHideControls();
  }, [scheduleHideControls]);

  const toggleMute = useCallback(() => {
    if (compact && onRequestAudioFocus && isMuted) {
      onRequestAudioFocus();
      setIsMuted(false);
      return;
    }
    setIsMuted((prev) => !prev);
    scheduleHideControls();
  }, [compact, isMuted, onRequestAudioFocus, scheduleHideControls]);

  const handleVolumeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = Number(e.target.value);
    setVolume(val);
    if (val > 0 && isMuted) {
      setIsMuted(false);
      if (compact && onRequestAudioFocus) onRequestAudioFocus();
    }
    try {
      localStorage.setItem('mobilizle_volume', String(val));
    } catch {
      // ignore
    }
  };

  const syncToLiveEdge = useCallback(() => {
    const video = videoRef.current;
    const hls = hlsRef.current;
    if (!video) return;
    if (hls && typeof hls.liveSyncPosition === 'number' && hls.liveSyncPosition > 0) {
      video.currentTime = hls.liveSyncPosition;
    } else if (video.seekable && video.seekable.length > 0) {
      video.currentTime = video.seekable.end(video.seekable.length - 1);
    }
    if (video.paused) {
      video.play().then(() => setStreamState('playing')).catch(() => undefined);
    }
  }, []);

  const toggleFullscreen = useCallback(async () => {
    const el = containerRef.current;
    if (!el) return;
    try {
      if (document.fullscreenElement === el) {
        await document.exitFullscreen();
      } else {
        await el.requestFullscreen();
      }
    } catch {
      // fallback ignored
    }
  }, []);

  const togglePip = useCallback(async () => {
    const video = videoRef.current;
    if (!video || !document.pictureInPictureEnabled) return;
    try {
      if (document.pictureInPictureElement === video) {
        await document.exitPictureInPicture();
      } else {
        await video.requestPictureInPicture();
      }
    } catch {
      // ignore if browser blocks PiP
    }
  }, []);

  const handleQualitySelect = (levelIndex: number) => {
    setSelectedLevel(levelIndex);
    setShowQualityMenu(false);
    if (hlsRef.current) {
      hlsRef.current.currentLevel = levelIndex;
    }
  };

  // Keyboard shortcuts for primary player
  useEffect(() => {
    if (compact) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')
      ) {
        return;
      }
      if (e.code === 'Space') {
        e.preventDefault();
        togglePlay();
      } else if (e.key === 'm' || e.key === 'M') {
        toggleMute();
      } else if (e.key === 'f' || e.key === 'F') {
        toggleFullscreen();
      } else if (e.key === 't' || e.key === 'T') {
        onToggleTheater?.();
      } else if (e.key === 'ArrowUp' && onPrevChannel) {
        e.preventDefault();
        onPrevChannel();
      } else if (e.key === 'ArrowDown' && onNextChannel) {
        e.preventDefault();
        onNextChannel();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [compact, togglePlay, toggleMute, toggleFullscreen, onToggleTheater, onPrevChannel, onNextChannel]);

  const program = getCurrentAndNextProgram(channel);

  return (
    <div
      ref={containerRef}
      onMouseMove={scheduleHideControls}
      onMouseLeave={() => {
        if (streamState === 'playing' && !showQualityMenu) setControlsVisible(false);
      }}
      onClick={() => {
        if (compact && onRequestAudioFocus && !isAudioFocused) {
          onRequestAudioFocus();
        }
      }}
      className={`relative aspect-video w-full bg-black rounded-xl overflow-hidden border select-none group ${
        compact && isAudioFocused
          ? 'border-[#E11D48]/70 max-w-[min(100%,calc((100dvh-160px)*16/9))] mx-auto'
          : compact
            ? 'border-white/[0.09] max-w-[min(100%,calc((100dvh-160px)*16/9))] mx-auto'
            : 'border-white/[0.09] max-w-[min(100%,calc((100dvh-116px)*16/9))] mx-auto'
      }`}
    >
      {/* Video Element */}
      <video
        ref={videoRef}
        playsInline
        onClick={togglePlay}
        onDoubleClick={toggleFullscreen}
        onPlay={() => setStreamState('playing')}
        onPause={() => setStreamState((prev) => (prev === 'error' ? 'error' : 'paused'))}
        onWaiting={() => setStreamState((prev) => (prev === 'error' ? 'error' : 'loading'))}
        onPlaying={() => setStreamState('playing')}
        className="w-full h-full object-contain bg-black cursor-pointer"
      />

      {/* Loading / Standby Backdrop */}
      {streamState === 'loading' && (
        <div className="absolute inset-0 z-10 flex flex-col items-center justify-center bg-[#08090C]">
          <img
            src={STAGE_BACKDROP_IMG}
            alt="Yayın stüdyosu hazırlanıyor"
            referrerPolicy="no-referrer"
            className="absolute inset-0 w-full h-full object-cover opacity-35"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#08090C] via-[#08090C]/70 to-[#08090C]/50" />
          <div className="relative z-10 flex flex-col items-center text-center px-6">
            <div className="w-11 h-11 rounded-full border-2 border-white/15 border-t-[#E11D48] animate-spin mb-4" />
            <p className="font-display text-lg font-semibold text-white">
              {channel.name} bağlanıyor
            </p>
            <p className="text-xs text-white/60 mt-1">
              {useProxy ? 'Proxy akışı üzerinden bağlanılıyor' : 'Canlı HLS yayını yükleniyor'}
            </p>
          </div>
        </div>
      )}

      {/* Error Recovery Overlay */}
      {streamState === 'error' && (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-[#08090C] px-6 text-center">
          <img
            src={STAGE_BACKDROP_IMG}
            alt="Yayın kesintisi arka planı"
            referrerPolicy="no-referrer"
            className="absolute inset-0 w-full h-full object-cover opacity-20"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#08090C] via-[#08090C]/85 to-[#08090C]/75" />
          <div className="relative z-10 max-w-md flex flex-col items-center">
            <ShieldAlert className="w-9 h-9 text-[#E11D48] mb-3" />
            <h3 className="font-display text-lg font-semibold text-white">
              {channel.name} yayınına ulaşılamadı
            </h3>
            <p className="text-sm text-white/65 mt-1.5 leading-relaxed">
              {errorMessage}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2.5 mt-5">
              <button
                type="button"
                onClick={() => setRetryToken((t) => t + 1)}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-[#E11D48] hover:bg-[#BE123C] rounded-lg transition-colors cursor-pointer whitespace-nowrap"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Tekrar Dene
              </button>
              {proxyAvailable && (
                <button
                  type="button"
                  onClick={() => {
                    setUseProxy((p) => !p);
                    setRetryToken((t) => t + 1);
                  }}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white/90 bg-white/10 hover:bg-white/15 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                >
                  {useProxy ? 'Doğrudan Bağlan' : 'Proxy ile Dene'}
                </button>
              )}
              {onNextChannel && (
                <button
                  type="button"
                  onClick={onNextChannel}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white/80 hover:text-white border border-white/15 hover:border-white/30 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                >
                  Sonraki Kanal
                  <SkipForward className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Top Scrim & Channel Info HUD */}
      <div
        className={`absolute inset-x-0 top-0 z-10 bg-gradient-to-b from-black/80 via-black/35 to-transparent px-4 sm:px-5 pt-4 pb-10 transition-opacity duration-200 ${
          controlsVisible || streamState !== 'playing' ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
      >
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <ChannelMark
              shortCode={channel.shortCode}
              accentHex={channel.accentHex}
              size={compact ? 'sm' : 'md'}
              active
            />
            <div className="min-w-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="font-mono-tabular text-xs text-white/55 shrink-0">
                  {channel.number}
                </span>
                <h2 className="font-display text-base sm:text-lg font-semibold text-white truncate">
                  {channel.name}
                </h2>
                {slotLabel && (
                  <span className="text-xs text-white/60 shrink-0">· {slotLabel}</span>
                )}
              </div>
              <div className="flex items-center gap-2 text-xs text-white/65 truncate mt-0.5">
                <span className="truncate">{program.current.title}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono-tabular shrink-0">{activeResolution}</span>
                {useProxy && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="shrink-0">Proxy</span>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {streamState === 'playing' && (
              <button
                type="button"
                onClick={syncToLiveEdge}
                title="Canlı yayın ucuna senkronize et"
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-white bg-black/55 hover:bg-black/75 border border-white/15 rounded-md transition-colors cursor-pointer whitespace-nowrap"
              >
                <Radio className="w-3.5 h-3.5 text-[#E11D48]" />
                Canlı
              </button>
            )}
            <button
              type="button"
              onClick={() => onToggleFavorite(channel.id)}
              aria-label={isFavorite ? 'Favorilerden çıkar' : 'Favorilere ekle'}
              title={isFavorite ? 'Favorilerden çıkar' : 'Favorilere ekle'}
              className={`p-2 rounded-md border transition-colors cursor-pointer ${
                isFavorite
                  ? 'bg-[#E11D48]/20 border-[#E11D48]/50 text-[#FB7185]'
                  : 'bg-black/50 border-white/15 text-white/80 hover:text-white hover:bg-black/70'
              }`}
            >
              <Star className={`w-4 h-4 ${isFavorite ? 'fill-current' : ''}`} />
            </button>
          </div>
        </div>
      </div>

      {/* Bottom Controls Scrim */}
      <div
        className={`absolute inset-x-0 bottom-0 z-10 bg-gradient-to-t from-black/90 via-black/55 to-transparent px-4 sm:px-5 pt-12 pb-3.5 transition-opacity duration-200 ${
          controlsVisible || streamState !== 'playing' ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
      >
        <div className="flex items-center justify-between gap-3">
          {/* Left Transport Controls */}
          <div className="flex items-center gap-1.5 sm:gap-2">
            {onPrevChannel && !compact && (
              <button
                type="button"
                onClick={onPrevChannel}
                aria-label="Önceki kanal"
                title="Önceki kanal (↑)"
                className="p-2 text-white/85 hover:text-white hover:bg-white/10 rounded-lg transition-colors cursor-pointer"
              >
                <SkipBack className="w-4 h-4" />
              </button>
            )}

            <button
              type="button"
              onClick={togglePlay}
              aria-label={streamState === 'playing' ? 'Duraklat' : 'Oynat'}
              title={streamState === 'playing' ? 'Duraklat (Boşluk)' : 'Oynat (Boşluk)'}
              className="p-2 text-white bg-white/12 hover:bg-white/20 rounded-lg transition-colors cursor-pointer"
            >
              {streamState === 'playing' ? (
                <Pause className="w-4 h-4 fill-current" />
              ) : (
                <Play className="w-4 h-4 fill-current" />
              )}
            </button>

            {onNextChannel && !compact && (
              <button
                type="button"
                onClick={onNextChannel}
                aria-label="Sonraki kanal"
                title="Sonraki kanal (↓)"
                className="p-2 text-white/85 hover:text-white hover:bg-white/10 rounded-lg transition-colors cursor-pointer"
              >
                <SkipForward className="w-4 h-4" />
              </button>
            )}

            {/* Volume Group */}
            <div className="flex items-center gap-2 ml-1">
              <button
                type="button"
                onClick={toggleMute}
                aria-label={isMuted ? 'Sesi aç' : 'Sesi kapat'}
                title={isMuted ? 'Sesi aç (M)' : 'Sesi kapat (M)'}
                className="p-2 text-white/85 hover:text-white hover:bg-white/10 rounded-lg transition-colors cursor-pointer"
              >
                {isMuted || volume === 0 ? (
                  <VolumeX className="w-4 h-4" />
                ) : (
                  <Volume2 className="w-4 h-4" />
                )}
              </button>
              {!compact && (
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={isMuted ? 0 : volume}
                  onChange={handleVolumeChange}
                  aria-label="Ses düzeyi"
                  className="tv-range w-20 sm:w-24 hidden sm:block"
                />
              )}
            </div>
          </div>

          {/* Right Utility Controls */}
          <div className="flex items-center gap-1 sm:gap-1.5 relative">
            {/* Quality Selector */}
            {levels.length > 1 && (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setShowQualityMenu((v) => !v)}
                  aria-label="Yayın kalitesi"
                  title="Yayın kalitesi"
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-mono-tabular text-white/85 hover:text-white hover:bg-white/10 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  <span>{selectedLevel === -1 ? `Oto (${activeResolution})` : activeResolution}</span>
                </button>
                {showQualityMenu && (
                  <div className="absolute right-0 bottom-full mb-2 w-40 bg-[#111318] border border-white/12 rounded-lg py-1 shadow-2xl z-30">
                    <button
                      type="button"
                      onClick={() => handleQualitySelect(-1)}
                      className={`w-full text-left px-3 py-1.5 text-xs transition-colors cursor-pointer flex items-center justify-between ${
                        selectedLevel === -1
                          ? 'text-white bg-white/10 font-medium'
                          : 'text-white/70 hover:text-white hover:bg-white/5'
                      }`}
                    >
                      <span>Otomatik</span>
                      <span className="font-mono-tabular text-[11px] text-white/50">Oto</span>
                    </button>
                    {levels.map((lvl) => (
                      <button
                        key={lvl.index}
                        type="button"
                        onClick={() => handleQualitySelect(lvl.index)}
                        className={`w-full text-left px-3 py-1.5 text-xs font-mono-tabular transition-colors cursor-pointer flex items-center justify-between ${
                          selectedLevel === lvl.index
                            ? 'text-white bg-white/10 font-medium'
                            : 'text-white/70 hover:text-white hover:bg-white/5'
                        }`}
                      >
                        <span>{lvl.label}</span>
                        {lvl.bitrate > 0 && (
                          <span className="text-[10px] text-white/45">
                            {(lvl.bitrate / 1000000).toFixed(1)} Mbps
                          </span>
                        )}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Direct/Proxy switch */}
            {!compact && proxyAvailable && (
              <button
                type="button"
                onClick={() => {
                  setUseProxy((p) => !p);
                  setRetryToken((t) => t + 1);
                }}
                title={useProxy ? 'Doğrudan akışa geç' : 'Proxy akışına geç'}
                className="hidden md:inline-flex items-center px-2.5 py-1.5 text-xs text-white/75 hover:text-white hover:bg-white/10 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
              >
                {useProxy ? 'Proxy Açık' : 'Doğrudan'}
              </button>
            )}

            {/* Multiview toggle */}
            {!compact && onToggleMultiview && (
              <button
                type="button"
                onClick={onToggleMultiview}
                aria-label="Çoklu ekran modu"
                title={multiviewActive ? 'Tek ekrana dön' : '2 Kanal Yan Yana İzle'}
                className={`p-2 rounded-lg transition-colors cursor-pointer ${
                  multiviewActive
                    ? 'text-white bg-[#E11D48]'
                    : 'text-white/85 hover:text-white hover:bg-white/10'
                }`}
              >
                <Columns2 className="w-4 h-4" />
              </button>
            )}

            {/* Theater mode */}
            {!compact && onToggleTheater && (
              <button
                type="button"
                onClick={onToggleTheater}
                aria-label="Sinema modu"
                title={theaterMode ? 'Standart görünüm (T)' : 'Sinema modu (T)'}
                className={`hidden lg:inline-flex p-2 rounded-lg transition-colors cursor-pointer ${
                  theaterMode
                    ? 'text-white bg-white/20'
                    : 'text-white/85 hover:text-white hover:bg-white/10'
                }`}
              >
                <RectangleHorizontal className="w-4 h-4" />
              </button>
            )}

            {/* Picture in Picture */}
            <button
              type="button"
              onClick={togglePip}
              aria-label="Pencere içinde pencere"
              title="Pencere içinde pencere (PiP)"
              className="p-2 text-white/85 hover:text-white hover:bg-white/10 rounded-lg transition-colors cursor-pointer"
            >
              <PictureInPicture2 className="w-4 h-4" />
            </button>

            {/* Fullscreen */}
            <button
              type="button"
              onClick={toggleFullscreen}
              aria-label={isFullscreen ? 'Tam ekrandan çık' : 'Tam ekran'}
              title={isFullscreen ? 'Tam ekrandan çık (F)' : 'Tam ekran (F)'}
              className="p-2 text-white/85 hover:text-white hover:bg-white/10 rounded-lg transition-colors cursor-pointer"
            >
              {isFullscreen ? <Minimize className="w-4 h-4" /> : <Maximize className="w-4 h-4" />}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
