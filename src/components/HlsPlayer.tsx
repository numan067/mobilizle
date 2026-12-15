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
  Columns2,
  ShieldAlert,
  Star,
  Scan,
} from 'lucide-react';
import type { Channel, QualityLevel, StreamState } from '../types/tv';
import { STAGE_BACKDROP_IMG } from '../data/channels';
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

type OrientationWithLock = ScreenOrientation & {
  lock?: (orientation: string) => Promise<void>;
  unlock?: () => void;
};

type WebkitFullscreenElement = HTMLDivElement & {
  webkitRequestFullscreen?: () => Promise<void> | void;
};

type WebkitVideoElement = HTMLVideoElement & {
  webkitEnterFullscreen?: () => void;
};

async function lockLandscapeOrientation(): Promise<boolean> {
  try {
    const orientation = window.screen?.orientation as OrientationWithLock | undefined;
    if (orientation?.lock) {
      try {
        await orientation.lock('landscape');
        return true;
      } catch {
        await orientation.lock('landscape-primary');
        return true;
      }
    }
  } catch {
    // Ignore on browsers that do not support orientation lock
  }
  return false;
}

function unlockScreenOrientation() {
  try {
    const orientation = window.screen?.orientation as OrientationWithLock | undefined;
    if (orientation?.unlock) {
      orientation.unlock();
    }
  } catch {
    // Ignore on unsupported browsers
  }
}

interface HlsPlayerProps {
  channel: Channel;
  isFavorite: boolean;
  onToggleFavorite: (channelId: string) => void;
  autoPlay?: boolean;
  onPlaybackStart?: () => void;
  onPrevChannel?: () => void;
  onNextChannel?: () => void;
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
  autoPlay = false,
  onPlaybackStart,
  onPrevChannel,
  onNextChannel,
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

  const [hasStarted, setHasStarted] = useState<boolean>(autoPlay);
  const [streamState, setStreamState] = useState<StreamState>(autoPlay ? 'loading' : 'idle');
  const [errorMessage, setErrorMessage] = useState<string>('');
  const [proxyAvailable, setProxyAvailable] = useState<boolean>(false);
  const [useProxy, setUseProxy] = useState<boolean>(false);
  const [retryToken, setRetryToken] = useState<number>(0);

  // Sync external autoPlay activation (e.g. when user selects a channel from dropdown)
  useEffect(() => {
    if (autoPlay && !hasStarted) {
      setHasStarted(true);
    }
  }, [autoPlay, hasStarted]);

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
  const [isPseudoFullscreen, setIsPseudoFullscreen] = useState<boolean>(false);
  const [forceCssLandscape, setForceCssLandscape] = useState<boolean>(false);
  const [fillScreen, setFillScreen] = useState<boolean>(true);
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
    }, 2800);
  }, [streamState, showQualityMenu]);

  useEffect(() => {
    return () => {
      if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    };
  }, []);

  const startPlayback = useCallback(() => {
    setHasStarted(true);
    onPlaybackStart?.();
    scheduleHideControls();
  }, [onPlaybackStart, scheduleHideControls]);

  // Main HLS playback lifecycle — only loads stream after user starts playback
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    if (!hasStarted) {
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
      video.removeAttribute('src');
      video.load();
      setStreamState('idle');
      return;
    }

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

    const attemptPlay = async () => {
      if (cancelled || !video) return;
      try {
        await video.play();
        if (!cancelled) setStreamState('playing');
      } catch {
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
        attemptPlay();
      };
      video.onerror = () => {
        if (!cancelled) {
          setStreamState('error');
          setErrorMessage('Video kaynağı yüklenemedi.');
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
        attemptPlay();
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
        setErrorMessage('Yayın kaynağı şu anda yanıt vermiyor.');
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
        attemptPlay();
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
    setErrorMessage('Tarayıcınız canlı yayın formatını desteklemiyor.');
    return () => {
      cancelled = true;
    };
  }, [hasStarted, channel.streamUrl, useProxy, proxyAvailable, retryToken]);

  // Listen for native fullscreen state changes and unlock orientation on exit
  useEffect(() => {
    const handleFsChange = () => {
      const fsEl =
        document.fullscreenElement ||
        (document as Document & { webkitFullscreenElement?: Element | null })
          .webkitFullscreenElement;
      const active = fsEl === containerRef.current;
      if (!active) {
        setIsFullscreen(false);
        setIsPseudoFullscreen(false);
        setForceCssLandscape(false);
        unlockScreenOrientation();
      } else {
        setIsFullscreen(true);
      }
    };
    document.addEventListener('fullscreenchange', handleFsChange);
    document.addEventListener('webkitfullscreenchange', handleFsChange);
    return () => {
      document.removeEventListener('fullscreenchange', handleFsChange);
      document.removeEventListener('webkitfullscreenchange', handleFsChange);
    };
  }, []);

  // Automatically clear CSS rotation fallback if device physically rotates to landscape
  useEffect(() => {
    if (!isFullscreen) return;
    const syncOrientation = () => {
      if (window.innerWidth >= window.innerHeight) {
        setForceCssLandscape(false);
      }
    };
    window.addEventListener('resize', syncOrientation);
    window.addEventListener('orientationchange', syncOrientation);
    return () => {
      window.removeEventListener('resize', syncOrientation);
      window.removeEventListener('orientationchange', syncOrientation);
    };
  }, [isFullscreen]);

  const togglePlay = useCallback(() => {
    if (!hasStarted) {
      startPlayback();
      return;
    }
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
  }, [hasStarted, startPlayback, scheduleHideControls]);

  const handleVideoClick = useCallback(() => {
    if (!hasStarted) {
      startPlayback();
      return;
    }
    if (!controlsVisible) {
      scheduleHideControls();
      return;
    }
    togglePlay();
  }, [hasStarted, startPlayback, controlsVisible, scheduleHideControls, togglePlay]);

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

  // Fullscreen + automatic horizontal (landscape) rotation & full-screen fill on mobile
  const toggleFullscreen = useCallback(async () => {
    const el = containerRef.current as WebkitFullscreenElement | null;
    const video = videoRef.current as WebkitVideoElement | null;
    if (!el) return;

    if (!hasStarted) {
      setHasStarted(true);
      onPlaybackStart?.();
    }

    const docWithWebkit = document as Document & {
      webkitFullscreenElement?: Element | null;
      webkitExitFullscreen?: () => Promise<void> | void;
    };

    const currentFs = document.fullscreenElement || docWithWebkit.webkitFullscreenElement;
    if (currentFs === el || isPseudoFullscreen) {
      unlockScreenOrientation();
      setIsPseudoFullscreen(false);
      setForceCssLandscape(false);
      setIsFullscreen(false);
      try {
        if (currentFs === el) {
          if (document.exitFullscreen) {
            await document.exitFullscreen();
          } else if (docWithWebkit.webkitExitFullscreen) {
            await docWithWebkit.webkitExitFullscreen();
          }
        }
      } catch {
        // ignore
      }
      scheduleHideControls();
      return;
    }

    let enteredNative = false;
    try {
      if (el.requestFullscreen) {
        await el.requestFullscreen({ navigationUI: 'hide' });
        enteredNative = true;
      } else if (el.webkitRequestFullscreen) {
        await el.webkitRequestFullscreen();
        enteredNative = true;
      }
    } catch {
      enteredNative = false;
    }

    if (enteredNative) {
      setIsFullscreen(true);
      const locked = await lockLandscapeOrientation();
      window.setTimeout(() => {
        if (!locked && window.innerHeight > window.innerWidth) {
          setForceCssLandscape(true);
        } else if (window.innerHeight > window.innerWidth) {
          // Even if lock resolved, double-check viewport actually rotated
          setForceCssLandscape(true);
        } else {
          setForceCssLandscape(false);
        }
      }, 220);
    } else if (video?.webkitEnterFullscreen) {
      try {
        video.webkitEnterFullscreen();
        void lockLandscapeOrientation();
      } catch {
        setIsPseudoFullscreen(true);
        setIsFullscreen(true);
        if (window.innerHeight > window.innerWidth) {
          setForceCssLandscape(true);
        }
      }
    } else {
      // Fallback full-viewport horizontal stage when native Fullscreen API is unavailable
      setIsPseudoFullscreen(true);
      setIsFullscreen(true);
      if (window.innerHeight > window.innerWidth) {
        setForceCssLandscape(true);
      }
    }

    scheduleHideControls();
  }, [hasStarted, isPseudoFullscreen, onPlaybackStart, scheduleHideControls]);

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
  }, [compact, togglePlay, toggleMute, toggleFullscreen, onPrevChannel, onNextChannel]);

  const stageWidthClass = compact
    ? 'w-full max-w-[min(100%,calc((100dvh-210px)*16/9))] mx-auto'
    : 'w-full max-w-[min(100%,calc((100dvh-188px)*16/9))] mx-auto';

  return (
    <div className={`flex flex-col ${stageWidthClass}`}>
      {/* Live Channel Logo Strip — Positioned Cleanly ABOVE the Live Video */}
      <div className="flex items-center justify-between gap-3 mb-2 px-0.5 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <ChannelMark
            shortCode={channel.shortCode}
            accentHex={channel.accentHex}
            size={compact ? 'sm' : 'md'}
            active
          />
          <div className="flex items-center gap-2 min-w-0">
            <h2 className="font-display text-sm sm:text-base font-semibold text-white truncate">
              {channel.name}
            </h2>
            {slotLabel && (
              <span className="text-[11px] text-white/45 shrink-0">· {slotLabel}</span>
            )}
            {streamState === 'playing' && (
              <span
                className="w-2 h-2 rounded-full bg-[#E11D48] shrink-0"
                title="Canlı yayında"
                aria-label="Canlı yayında"
              />
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={() => onToggleFavorite(channel.id)}
          aria-label={isFavorite ? 'Favorilerden çıkar' : 'Favorilere ekle'}
          title={isFavorite ? 'Favorilerden çıkar' : 'Favorilere ekle'}
          className={`p-1.5 rounded-lg border transition-colors cursor-pointer shrink-0 ${
            isFavorite
              ? 'bg-[#E11D48]/15 border-[#E11D48]/45 text-[#FB7185]'
              : 'bg-white/[0.04] border-white/[0.1] text-white/65 hover:text-white hover:bg-white/[0.08]'
          }`}
        >
          <Star className={`w-4 h-4 ${isFavorite ? 'fill-current' : ''}`} />
        </button>
      </div>

      {/* 16:9 Live Video Container — Clean, Zero Unnecessary Text Overlays */}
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
        className={`player-fs-stage relative bg-black overflow-hidden select-none group ${
          isFullscreen
            ? isPseudoFullscreen
              ? 'fixed inset-0 z-[100] w-screen h-dvh rounded-none border-0'
              : 'w-screen h-dvh rounded-none border-0'
            : `aspect-video w-full rounded-xl border ${
                compact && isAudioFocused ? 'border-[#E11D48]/70' : 'border-white/[0.09]'
              }`
        }`}
      >
        {/* Inner Stage — Rotates 90deg to Fill Portrait Phone Horizontally if OS Lock Is Blocked */}
        <div
          className={
            isFullscreen && forceCssLandscape
              ? 'fixed top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 rotate-90 w-[100dvh] h-[100vw] bg-black overflow-hidden'
              : 'relative w-full h-full'
          }
        >
        {/* Video Element */}
        <video
          ref={videoRef}
          playsInline
          onClick={handleVideoClick}
          onDoubleClick={toggleFullscreen}
          onPlay={() => setStreamState('playing')}
          onPause={() => setStreamState((prev) => (prev === 'error' || prev === 'idle' ? prev : 'paused'))}
          onWaiting={() => setStreamState((prev) => (prev === 'error' || prev === 'idle' ? prev : 'loading'))}
          onPlaying={() => setStreamState('playing')}
          className={`w-full h-full bg-black cursor-pointer ${
            isFullscreen && fillScreen ? 'object-cover' : 'object-contain'
          }`}
        />

        {/* Initial Standby Overlay (No Autoplay on Page Load) */}
        {streamState === 'idle' && (
          <div className="absolute inset-0 z-10 flex items-center justify-center bg-[#08090C]">
            <img
              src={STAGE_BACKDROP_IMG}
              alt=""
              referrerPolicy="no-referrer"
              className="absolute inset-0 w-full h-full object-cover opacity-35"
            />
            <div className="absolute inset-0 bg-black/50" />
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                startPlayback();
              }}
              aria-label={`${channel.name} yayınını başlat`}
              className="relative z-10 w-16 h-16 sm:w-20 sm:h-20 rounded-full bg-[#E11D48] hover:bg-[#BE123C] text-white flex items-center justify-center shadow-2xl shadow-black/70 transition-transform hover:scale-105 active:scale-95 cursor-pointer"
            >
              <Play className="w-7 h-7 sm:w-8 sm:h-8 fill-current ml-1" />
            </button>
          </div>
        )}

        {/* Minimal Loading Spinner (No Text Clutter Over Stream) */}
        {streamState === 'loading' && (
          <div className="absolute inset-0 z-10 flex items-center justify-center bg-black/55 pointer-events-none">
            <div className="w-10 h-10 rounded-full border-2 border-white/20 border-t-[#E11D48] animate-spin" />
          </div>
        )}

        {/* Compact Error Recovery Overlay */}
        {streamState === 'error' && (
          <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-[#08090C]/95 px-6 text-center">
            <ShieldAlert className="w-8 h-8 text-[#E11D48] mb-2.5" />
            <p className="text-sm text-white/85 font-medium">{errorMessage}</p>
            <div className="flex flex-wrap items-center justify-center gap-2.5 mt-4">
              <button
                type="button"
                onClick={() => setRetryToken((t) => t + 1)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#E11D48] hover:bg-[#BE123C] rounded-lg transition-colors cursor-pointer whitespace-nowrap"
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
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white/90 bg-white/10 hover:bg-white/15 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                >
                  {useProxy ? 'Doğrudan' : 'Proxy'}
                </button>
              )}
              {onNextChannel && (
                <button
                  type="button"
                  onClick={onNextChannel}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white/80 hover:text-white border border-white/15 hover:border-white/30 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                >
                  Sonraki
                  <SkipForward className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        )}

        {/* Minimal Bottom Icon Controls — Auto-Hides During Live Playback */}
        <div
          className={`absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-black/85 via-black/40 to-transparent px-3 sm:px-4 pt-10 pb-2.5 transition-opacity duration-200 ${
            controlsVisible || streamState === 'paused' || streamState === 'idle'
              ? 'opacity-100'
              : 'opacity-0 pointer-events-none'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            {/* Left Transport Controls */}
            <div className="flex items-center gap-1">
              {onPrevChannel && !compact && (
                <button
                  type="button"
                  onClick={onPrevChannel}
                  aria-label="Önceki kanal"
                  className="p-2 text-white/85 hover:text-white hover:bg-white/10 rounded-lg transition-colors cursor-pointer"
                >
                  <SkipBack className="w-4 h-4" />
                </button>
              )}

              <button
                type="button"
                onClick={togglePlay}
                aria-label={streamState === 'playing' ? 'Duraklat' : 'Oynat'}
                className="p-2 text-white bg-white/15 hover:bg-white/25 rounded-lg transition-colors cursor-pointer"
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
                  className="p-2 text-white/85 hover:text-white hover:bg-white/10 rounded-lg transition-colors cursor-pointer"
                >
                  <SkipForward className="w-4 h-4" />
                </button>
              )}

              {/* Volume Group */}
              <div className="flex items-center gap-1.5 ml-0.5">
                <button
                  type="button"
                  onClick={toggleMute}
                  aria-label={isMuted ? 'Sesi aç' : 'Sesi kapat'}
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
                    className="tv-range w-20 hidden sm:block"
                  />
                )}
              </div>
            </div>

            {/* Right Utility Controls */}
            <div className="flex items-center gap-1 relative">
              {levels.length > 1 && (
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setShowQualityMenu((v) => !v)}
                    aria-label="Yayın kalitesi"
                    className="inline-flex items-center gap-1 px-2 py-1.5 text-xs font-mono-tabular text-white/85 hover:text-white hover:bg-white/10 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">
                      {selectedLevel === -1 ? activeResolution : activeResolution}
                    </span>
                  </button>
                  {showQualityMenu && (
                    <div className="absolute right-0 bottom-full mb-2 w-36 bg-[#111318] border border-white/12 rounded-lg py-1 shadow-2xl z-30">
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
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {!compact && onToggleMultiview && (
                <button
                  type="button"
                  onClick={onToggleMultiview}
                  aria-label="Çoklu ekran modu"
                  title={multiviewActive ? 'Tek ekrana dön' : 'Çoklu ekran'}
                  className={`p-2 rounded-lg transition-colors cursor-pointer ${
                    multiviewActive
                      ? 'text-white bg-[#E11D48]'
                      : 'text-white/85 hover:text-white hover:bg-white/10'
                  }`}
                >
                  <Columns2 className="w-4 h-4" />
                </button>
              )}

              <button
                type="button"
                onClick={togglePip}
                aria-label="Pencere içinde pencere"
                className="hidden sm:inline-flex p-2 text-white/85 hover:text-white hover:bg-white/10 rounded-lg transition-colors cursor-pointer"
              >
                <PictureInPicture2 className="w-4 h-4" />
              </button>

              {/* Edge-to-Edge Fill vs Fit Toggle while in Fullscreen */}
              {isFullscreen && (
                <button
                  type="button"
                  onClick={() => {
                    setFillScreen((f) => !f);
                    scheduleHideControls();
                  }}
                  aria-label={fillScreen ? 'Orijinal orana sığdır' : 'Ekranı tamamen kapla'}
                  title={fillScreen ? 'Orijinal oran' : 'Ekranı kapla'}
                  className={`p-2 rounded-lg transition-colors cursor-pointer ${
                    fillScreen
                      ? 'text-white bg-[#E11D48]'
                      : 'text-white/85 hover:text-white hover:bg-white/10'
                  }`}
                >
                  <Scan className="w-4 h-4" />
                </button>
              )}

              {/* Fullscreen + Landscape Orientation Lock */}
              <button
                type="button"
                onClick={toggleFullscreen}
                aria-label={isFullscreen ? 'Tam ekrandan çık' : 'Yatay tam ekran'}
                title={isFullscreen ? 'Tam ekrandan çık (F)' : 'Yatay tam ekran (F)'}
                className="p-2 text-white bg-white/15 hover:bg-white/25 rounded-lg transition-colors cursor-pointer"
              >
                {isFullscreen ? <Minimize className="w-4 h-4" /> : <Maximize className="w-4 h-4" />}
              </button>
            </div>
          </div>
        </div>
        </div>
      </div>
    </div>
  );
};
