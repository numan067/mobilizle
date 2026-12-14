import type { Channel, ChannelCategory, ProgramSlot } from '../types/tv';

const CATEGORY_MAP: Array<{ match: RegExp; category: Exclude<ChannelCategory, 'Tümü'> }> = [
  { match: /news|haber|ekonomi|finans/i, category: 'Haber' },
  { match: /sport|spor|futbol|racing|yarış/i, category: 'Spor' },
  { match: /music|müzik|pop|arabesk|rock/i, category: 'Müzik' },
  { match: /kids|çocuk|cocuk|cartoon|anim/i, category: 'Çocuk' },
  { match: /doc|belgesel|kültür|kultur|edu|eğitim|egitim|science|nature/i, category: 'Belgesel & Kültür' },
  { match: /world|int|english|arabic|deutsch|france/i, category: 'Uluslararası' },
  { match: /general|national|ulusal|entertainment|eğlence/i, category: 'Ulusal' },
];

const ACCENT_PALETTE = [
  '#DC2626',
  '#2563EB',
  '#0D9488',
  '#D97706',
  '#7C3AED',
  '#0284C7',
  '#E11D48',
  '#059669',
];

function inferCategory(groupTitle: string, name: string): Exclude<ChannelCategory, 'Tümü'> {
  const haystack = `${groupTitle} ${name}`;
  for (const rule of CATEGORY_MAP) {
    if (rule.match.test(haystack)) {
      return rule.category;
    }
  }
  return 'Özel';
}

function makeShortCode(name: string): string {
  const cleaned = name
    .replace(/\(.*?\)|\[.*?\]/g, '')
    .replace(/[^a-zA-Z0-9ğüşöçıİĞÜŞÖÇ\s]/g, ' ')
    .trim();
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'TV';
  if (parts.length === 1) return parts[0].slice(0, 4).toUpperCase();
  return parts
    .slice(0, 2)
    .map((p) => p.slice(0, 2))
    .join('')
    .toUpperCase();
}

export function buildDefaultSchedule(category: Exclude<ChannelCategory, 'Tümü'>, name: string): ProgramSlot[] {
  if (category === 'Haber') {
    return [
      { startHour: 0, durationHours: 6, title: 'Gece Bülteni & Gündem Özeti', subtitle: 'Dünyadan ve Türkiye’den son gelişmeler' },
      { startHour: 6, durationHours: 4, title: 'Sabah Ajansı', subtitle: 'Güne başlarken manşetler ve canlı bağlantılar' },
      { startHour: 10, durationHours: 4, title: 'Gün Ortası & Ekonomi', subtitle: 'Piyasalar, sıcak gelişmeler ve uzman yorumları' },
      { startHour: 14, durationHours: 4, title: 'Gündem Özel', subtitle: 'Muhabir bağlantıları ve canlı yayın dosyaları' },
      { startHour: 18, durationHours: 3, title: 'Ana Haber Bülteni', subtitle: 'Günün öne çıkan tüm gelişmeleri' },
      { startHour: 21, durationHours: 3, title: 'Akşam Tartışma & Analiz', subtitle: 'Stüdyo konuklarıyla derinlemesine gündem' },
    ];
  }
  if (category === 'Spor') {
    return [
      { startHour: 0, durationHours: 7, title: 'Günün Özetleri & Tekrarlar', subtitle: 'Haftanın karşılaşmaları ve özel kesitler' },
      { startHour: 7, durationHours: 5, title: 'Sabah Sporu', subtitle: 'Transfer gündemi ve günün maç programı' },
      { startHour: 12, durationHours: 5, title: 'Canlı Turnuva & Etkinlik', subtitle: 'Sahadan anlık yayın ve teknik analiz' },
      { startHour: 17, durationHours: 4, title: 'Maç Önü & Stüdyo', subtitle: 'Kadrolar, istatistikler ve canlı bağlantılar' },
      { startHour: 21, durationHours: 3, title: 'Akşam Spor Masası', subtitle: 'Karşılaşma değerlendirmeleri ve özetler' },
    ];
  }
  if (category === 'Müzik') {
    return [
      { startHour: 0, durationHours: 7, title: 'Gece Akustik Seçkisi', subtitle: 'Kesintisiz gece müzik yayını' },
      { startHour: 7, durationHours: 5, title: 'Sabah Ritmi', subtitle: 'Güne enerjik başlayan popüler klipler' },
      { startHour: 12, durationHours: 5, title: 'Günün En Çok İstenenleri', subtitle: 'Haftanın listesi ve canlı performanslar' },
      { startHour: 17, durationHours: 4, title: 'Akşamüstü Konser Kuşağı', subtitle: 'Özel sahne kayıtları ve akustik oturumlar' },
      { startHour: 21, durationHours: 3, title: 'Prime Time Top 20', subtitle: 'Günün öne çıkan müzik listesi' },
    ];
  }
  if (category === 'Çocuk') {
    return [
      { startHour: 0, durationHours: 7, title: 'Uyku Öncesi Masallar', subtitle: 'Sakinleştirici animasyon kuşağı' },
      { startHour: 7, durationHours: 5, title: 'Sabah Çizgi Kuşağı', subtitle: 'Eğitici ve eğlenceli bölümler' },
      { startHour: 12, durationHours: 5, title: 'Keşif & Oyun Zamanı', subtitle: 'Bilim, doğa ve macera dizileri' },
      { startHour: 17, durationHours: 4, title: 'Aile Sineması & Animasyon', subtitle: 'Günün seçkin uzun metraj yapımı' },
      { startHour: 21, durationHours: 3, title: 'İyi Geceler Kuşağı', subtitle: 'Küçük izleyiciler için sakin hikayeler' },
    ];
  }
  return [
    { startHour: 0, durationHours: 7, title: `${name} Gece Kuşağı`, subtitle: 'Seçkin yapımlar ve özel tekrarlar' },
    { startHour: 7, durationHours: 5, title: 'Güne Başlarken', subtitle: 'Yaşam, kültür ve günün başlıkları' },
    { startHour: 12, durationHours: 5, title: 'Öğle Kuşağı & Belgesel', subtitle: 'Özel dosya ve aktüel programlar' },
    { startHour: 17, durationHours: 3, title: 'Akşam Bülteni & Magazin', subtitle: 'Günün özeti ve canlı bağlantılar' },
    { startHour: 20, durationHours: 4, title: 'Prime Time Özel Yayın', subtitle: 'Günün öne çıkan yerli yapım ve programı' },
  ];
}

export function parseM3uPlaylist(rawText: string, existingCount: number): Channel[] {
  const lines = rawText.split(/\r?\n/).map((l) => l.trim());
  const parsed: Channel[] = [];
  const seenUrls = new Set<string>();

  let pendingMeta: { name: string; group: string; resolution: string } | null = null;

  for (const line of lines) {
    if (!line) continue;

    if (line.startsWith('#EXTINF')) {
      const groupMatch = line.match(/group-title="([^"]*)"/i);
      const commaIdx = line.lastIndexOf(',');
      const rawTitle = commaIdx >= 0 ? line.slice(commaIdx + 1).trim() : 'Özel Kanal';
      const cleanName = rawTitle.replace(/\s*\((?:1080p|720p|480p|360p|576p|4K|HD)\)\s*/gi, '').replace(/\s*\[.*?\]\s*/g, '').trim() || 'Özel Kanal';
      const resMatch = rawTitle.match(/\b(4K|2160p|1080p|720p|576p|480p|360p)\b/i);

      pendingMeta = {
        name: cleanName,
        group: groupMatch ? groupMatch[1] : '',
        resolution: resMatch ? resMatch[1].toUpperCase() : 'HD',
      };
      continue;
    }

    if (line.startsWith('#')) continue;

    if (/^https?:\/\//i.test(line) && !seenUrls.has(line)) {
      seenUrls.add(line);
      const meta = pendingMeta ?? { name: `Canlı Kanal ${existingCount + parsed.length + 1}`, group: '', resolution: 'HD' };
      const category = inferCategory(meta.group, meta.name);
      const idx = existingCount + parsed.length + 1;

      parsed.push({
        id: `m3u-${Date.now()}-${parsed.length}`,
        number: String(idx).padStart(2, '0'),
        name: meta.name,
        shortCode: makeShortCode(meta.name),
        category,
        streamUrl: line,
        language: 'TR',
        resolution: meta.resolution,
        broadcaster: meta.group || 'M3U Yayını',
        description: `${meta.name} canlı akış kaynağı.`,
        accentHex: ACCENT_PALETTE[parsed.length % ACCENT_PALETTE.length],
        preferProxy: false,
        isCustom: true,
        schedule: buildDefaultSchedule(category, meta.name),
      });

      pendingMeta = null;
    }
  }

  return parsed;
}

export function getCurrentAndNextProgram(channel: Channel, now: Date = new Date()) {
  const currentMinutes = now.getHours() * 60 + now.getMinutes();
  const slots = channel.schedule;

  let activeIdx = 0;
  for (let i = 0; i < slots.length; i++) {
    const startMin = slots[i].startHour * 60;
    const endMin = (slots[i].startHour + slots[i].durationHours) * 60;
    if (currentMinutes >= startMin && currentMinutes < endMin) {
      activeIdx = i;
      break;
    }
  }

  const current = slots[activeIdx] ?? slots[0];
  const next = slots[(activeIdx + 1) % slots.length] ?? current;

  const startMin = current.startHour * 60;
  const totalMin = Math.max(1, current.durationHours * 60);
  const elapsed = Math.max(0, Math.min(totalMin, currentMinutes - startMin));
  const progress = Math.round((elapsed / totalMin) * 100);

  const formatTime = (hour: number) => `${String(hour % 24).padStart(2, '0')}:00`;

  return {
    current,
    next,
    progress,
    currentRange: `${formatTime(current.startHour)} – ${formatTime(current.startHour + current.durationHours)}`,
    nextRange: `${formatTime(next.startHour)} – ${formatTime(next.startHour + next.durationHours)}`,
  };
}
