export type ChannelCategory =
  | 'Tümü'
  | 'Ulusal'
  | 'Haber'
  | 'Spor'
  | 'Müzik'
  | 'Çocuk'
  | 'Belgesel & Kültür'
  | 'Uluslararası'
  | 'Özel';

export interface ProgramSlot {
  startHour: number; // 0-23
  durationHours: number;
  title: string;
  subtitle: string;
}

export interface Channel {
  id: string;
  number: string;
  name: string;
  shortCode: string;
  category: Exclude<ChannelCategory, 'Tümü'>;
  streamUrl: string;
  language: string;
  resolution: string;
  broadcaster: string;
  description: string;
  accentHex: string;
  preferProxy?: boolean;
  isCustom?: boolean;
  schedule: ProgramSlot[];
}

export type NavSection = 'canli' | 'kanallar' | 'favoriler';

export type StreamState = 'idle' | 'loading' | 'playing' | 'paused' | 'error';

export interface QualityLevel {
  index: number;
  height: number;
  bitrate: number;
  label: string;
}
