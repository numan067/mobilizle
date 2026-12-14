import React, { useState } from 'react';
import { X, Plus, Upload, Globe, CheckCircle2, AlertCircle, Loader2 } from 'lucide-react';
import type { Channel } from '../types/tv';
import { buildDefaultSchedule, parseM3uPlaylist } from '../utils/m3uParser';

interface ImportModalProps {
  open: boolean;
  existingCount: number;
  onClose: () => void;
  onAddChannels: (channels: Channel[], autoPlayFirst: boolean) => void;
}

const IPTV_ORG_TR_URL = 'https://iptv-org.github.io/iptv/countries/tr.m3u';

export const ImportModal: React.FC<ImportModalProps> = ({
  open,
  existingCount,
  onClose,
  onAddChannels,
}) => {
  const [activeTab, setActiveTab] = useState<'single' | 'm3u'>('single');

  // Single channel state
  const [channelName, setChannelName] = useState('');
  const [streamUrl, setStreamUrl] = useState('');
  const [preferProxy, setPreferProxy] = useState(false);

  // M3U import state
  const [m3uUrl, setM3uUrl] = useState('');
  const [loadingM3u, setLoadingM3u] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'error' | 'success'; message: string } | null>(
    null
  );

  if (!open) return null;

  const handleSingleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    const trimmedName = channelName.trim();
    const trimmedUrl = streamUrl.trim();
    if (!trimmedName || !trimmedUrl) {
      setFeedback({ type: 'error', message: 'Lütfen kanal adı ve yayın adresini girin.' });
      return;
    }

    try {
      const parsed = new URL(trimmedUrl);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw new Error('protocol');
      }
    } catch {
      setFeedback({
        type: 'error',
        message: 'Geçerli bir http:// veya https:// yayın adresi (.m3u8 / .mp4) girin.',
      });
      return;
    }

    const shortCode = trimmedName
      .split(/\s+/)
      .slice(0, 2)
      .map((s) => s.slice(0, 2))
      .join('')
      .toUpperCase();

    const newChannel: Channel = {
      id: `custom-${Date.now()}`,
      number: String(existingCount + 1).padStart(2, '0'),
      name: trimmedName,
      shortCode: shortCode || 'TV',
      category: 'Özel',
      streamUrl: trimmedUrl,
      language: 'TR',
      resolution: 'HD',
      broadcaster: 'Özel Akış',
      description: `${trimmedName} özel eklenen canlı yayın kanalı.`,
      accentHex: '#E11D48',
      preferProxy,
      isCustom: true,
      schedule: buildDefaultSchedule('Özel', trimmedName),
    };

    onAddChannels([newChannel], true);
    setChannelName('');
    setStreamUrl('');
    setPreferProxy(false);
    onClose();
  };

  const fetchAndImportM3u = async (targetUrl: string) => {
    setFeedback(null);
    const cleaned = targetUrl.trim();
    if (!cleaned) {
      setFeedback({ type: 'error', message: 'Lütfen bir M3U oynatma listesi bağlantısı girin.' });
      return;
    }

    setLoadingM3u(true);
    try {
      let text = '';
      try {
        const res = await fetch(`/api/m3u?url=${encodeURIComponent(cleaned)}`);
        const candidate = await res.text();
        if (res.ok && !/^\s*<!doctype html/i.test(candidate)) {
          text = candidate;
        }
      } catch {
        // Fallback to direct fetch on static Firebase Hosting
      }

      if (!text) {
        const directRes = await fetch(cleaned);
        if (!directRes.ok) {
          throw new Error(`Oynatma listesi indirilemedi (HTTP ${directRes.status}).`);
        }
        text = await directRes.text();
      }

      const imported = parseM3uPlaylist(text, existingCount);
      if (imported.length === 0) {
        throw new Error('Listedeki geçerli yayın akışları çözümlenemedi.');
      }
      onAddChannels(imported, false);
      setFeedback({
        type: 'success',
        message: `${imported.length} kanal başarıyla listeye eklendi.`,
      });
      setM3uUrl('');
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Liste içe aktarılırken bir hata oluştu.',
      });
    } finally {
      setLoadingM3u(false);
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    setFeedback(null);
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      const imported = parseM3uPlaylist(text, existingCount);
      if (imported.length === 0) {
        setFeedback({
          type: 'error',
          message: 'Seçilen dosyada geçerli M3U yayın adresi bulunamadı.',
        });
        return;
      }
      onAddChannels(imported, false);
      setFeedback({
        type: 'success',
        message: `${file.name} dosyasından ${imported.length} kanal eklendi.`,
      });
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="import-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-lg rounded-2xl bg-[#111318] border border-white/[0.12] overflow-hidden shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/[0.08]">
          <div>
            <h2
              id="import-modal-title"
              className="font-display text-lg font-semibold text-white"
            >
              Kanal veya M3U Listesi Ekle
            </h2>
            <p className="text-xs text-white/55 mt-0.5">
              HLS (.m3u8), MP4 akışı veya M3U oynatma listelerini doğrudan izleyin.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Kapat"
            className="p-2 text-white/60 hover:text-white hover:bg-white/[0.06] rounded-lg transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode Switch */}
        <div className="px-6 pt-5">
          <div className="grid grid-cols-2 gap-1 p-1 bg-[#08090C] rounded-lg border border-white/[0.06]">
            <button
              type="button"
              onClick={() => {
                setActiveTab('single');
                setFeedback(null);
              }}
              className={`py-2 px-3 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                activeTab === 'single'
                  ? 'bg-white text-[#08090C]'
                  : 'text-white/65 hover:text-white'
              }`}
            >
              Tek Kanal Ekle
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('m3u');
                setFeedback(null);
              }}
              className={`py-2 px-3 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                activeTab === 'm3u'
                  ? 'bg-white text-[#08090C]'
                  : 'text-white/65 hover:text-white'
              }`}
            >
              M3U Listesi İçe Aktar
            </button>
          </div>
        </div>

        <div className="p-6">
          {feedback && (
            <div
              className={`mb-4 px-3.5 py-2.5 rounded-lg border text-xs flex items-start gap-2.5 ${
                feedback.type === 'error'
                  ? 'bg-[#E11D48]/10 border-[#E11D48]/30 text-[#FDA4AF]'
                  : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
              }`}
            >
              {feedback.type === 'error' ? (
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              ) : (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              )}
              <span>{feedback.message}</span>
            </div>
          )}

          {activeTab === 'single' ? (
            <form onSubmit={handleSingleSubmit} className="space-y-4">
              <div>
                <label
                  htmlFor="channel-name-input"
                  className="block text-xs font-medium text-white/75 mb-1.5"
                >
                  Kanal Adı
                </label>
                <input
                  id="channel-name-input"
                  type="text"
                  value={channelName}
                  onChange={(e) => setChannelName(e.target.value)}
                  placeholder="Örn. Yerel TV HD"
                  className="w-full px-3.5 py-2.5 text-sm text-white bg-[#08090C] border border-white/[0.12] rounded-lg placeholder:text-white/35 focus:outline-none focus:border-white/40"
                />
              </div>

              <div>
                <label
                  htmlFor="stream-url-input"
                  className="block text-xs font-medium text-white/75 mb-1.5"
                >
                  Yayın Adresi (HLS .m3u8 veya MP4)
                </label>
                <input
                  id="stream-url-input"
                  type="url"
                  value={streamUrl}
                  onChange={(e) => setStreamUrl(e.target.value)}
                  placeholder="https://ornek.com/canli/master.m3u8"
                  className="w-full px-3.5 py-2.5 text-sm font-mono-tabular text-white bg-[#08090C] border border-white/[0.12] rounded-lg placeholder:text-white/35 focus:outline-none focus:border-white/40"
                />
              </div>

              <div className="pt-1">
                <label className="inline-flex items-center gap-2.5 text-xs text-white/75 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={preferProxy}
                    onChange={(e) => setPreferProxy(e.target.checked)}
                    className="w-4 h-4 rounded border-white/25 bg-[#08090C] accent-[#E11D48]"
                  />
                  Proxy üzerinden oynat (CORS veya HTTP akışlar için)
                </label>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 text-xs font-medium text-white/70 hover:text-white rounded-lg transition-colors cursor-pointer"
                >
                  Vazgeç
                </button>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#E11D48] hover:bg-[#BE123C] rounded-lg transition-colors cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Ekle ve İzle
                </button>
              </div>
            </form>
          ) : (
            <div className="space-y-5">
              {/* Quick Open Public Turkish Directory */}
              <div className="p-4 rounded-xl bg-[#08090C] border border-white/[0.08]">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <h3 className="text-sm font-medium text-white">
                      Açık Türkiye Kanal Dizini (IPTV-Org)
                    </h3>
                    <p className="text-xs text-white/55 mt-1 leading-relaxed">
                      Halka açık ulusal ve yerel Türk televizyon akışlarını tek tıkla listenize
                      ekleyin.
                    </p>
                  </div>
                  <Globe className="w-4 h-4 text-white/45 shrink-0 mt-0.5" />
                </div>
                <button
                  type="button"
                  disabled={loadingM3u}
                  onClick={() => fetchAndImportM3u(IPTV_ORG_TR_URL)}
                  className="mt-3.5 inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-white bg-white/[0.1] hover:bg-white/[0.16] disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
                >
                  {loadingM3u ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Plus className="w-3.5 h-3.5" />
                  )}
                  Türkiye Açık Listesini Yükle
                </button>
              </div>

              {/* Paste M3U URL */}
              <div>
                <label
                  htmlFor="m3u-url-input"
                  className="block text-xs font-medium text-white/75 mb-1.5"
                >
                  M3U / M3U8 Oynatma Listesi URL’si
                </label>
                <div className="flex gap-2">
                  <input
                    id="m3u-url-input"
                    type="url"
                    value={m3uUrl}
                    onChange={(e) => setM3uUrl(e.target.value)}
                    placeholder="https://ornek.com/kanallar.m3u"
                    className="flex-1 min-w-0 px-3.5 py-2 text-sm font-mono-tabular text-white bg-[#08090C] border border-white/[0.12] rounded-lg placeholder:text-white/35 focus:outline-none focus:border-white/40"
                  />
                  <button
                    type="button"
                    disabled={loadingM3u}
                    onClick={() => fetchAndImportM3u(m3uUrl)}
                    className="px-4 py-2 text-xs font-medium text-white bg-[#E11D48] hover:bg-[#BE123C] disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {loadingM3u ? 'Yükleniyor...' : 'İçe Aktar'}
                  </button>
                </div>
              </div>

              {/* Upload local .m3u file */}
              <div className="pt-1 border-t border-white/[0.08]">
                <label className="flex items-center justify-between gap-4 px-4 py-3 rounded-xl border border-dashed border-white/[0.16] hover:border-white/30 bg-[#08090C]/60 cursor-pointer transition-colors">
                  <div className="flex items-center gap-3 min-w-0">
                    <Upload className="w-4 h-4 text-white/60 shrink-0" />
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-white">
                        Bilgisayardan .m3u / .m3u8 dosyası yükle
                      </div>
                      <div className="text-[11px] text-white/45">
                        Dosyanız yalnızca tarayıcınızda işlenir ve yerel olarak saklanır.
                      </div>
                    </div>
                  </div>
                  <span className="text-xs font-medium text-white/80 shrink-0">Dosya Seç</span>
                  <input
                    type="file"
                    accept=".m3u,.m3u8,text/plain"
                    onChange={handleFileUpload}
                    className="sr-only"
                  />
                </label>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
