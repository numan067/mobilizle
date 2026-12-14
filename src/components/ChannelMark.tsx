import React from 'react';

interface ChannelMarkProps {
  shortCode: string;
  accentHex: string;
  size?: 'sm' | 'md' | 'lg';
  active?: boolean;
}

export const ChannelMark: React.FC<ChannelMarkProps> = ({
  shortCode,
  accentHex,
  size = 'md',
  active = false,
}) => {
  const sizeClass =
    size === 'sm'
      ? 'w-9 h-9 text-[11px] rounded-lg'
      : size === 'lg'
        ? 'w-12 h-12 text-xs rounded-xl'
        : 'w-10 h-10 text-[11px] rounded-lg';

  return (
    <div
      className={`${sizeClass} relative shrink-0 flex items-center justify-center font-display font-bold tracking-tight select-none overflow-hidden border transition-colors duration-150 ${
        active
          ? 'border-white/30 text-white'
          : 'border-white/10 text-white/95'
      }`}
      style={{
        background: `linear-gradient(145deg, ${accentHex}28 0%, #151821 72%)`,
      }}
      aria-hidden="true"
    >
      <span
        className="absolute inset-x-0 top-0 h-[2px]"
        style={{ backgroundColor: accentHex }}
      />
      <span className="px-1 truncate">{shortCode}</span>
    </div>
  );
};
