import { useState } from 'react';
import { getInitials } from '../utils/voiceMatch';

interface ContactAvatarProps {
  name: string;
  photoUrl: string | null;
  size?: 'sm' | 'md' | 'lg';
}

const SIZE_CLASSES = {
  sm: 'h-10 w-10 text-xs',
  md: 'h-11 w-11 text-sm',
  lg: 'h-16 w-16 text-lg',
};

export function ContactAvatar({ name, photoUrl, size = 'md' }: ContactAvatarProps) {
  const [imgFailed, setImgFailed] = useState(false);

  if (photoUrl && !imgFailed) {
    return (
      <img
        src={photoUrl}
        alt={name}
        referrerPolicy="no-referrer"
        onError={() => setImgFailed(true)}
        className={`${SIZE_CLASSES[size]} shrink-0 rounded-full object-cover border border-slate-200 bg-slate-100`}
      />
    );
  }

  return (
    <div
      aria-hidden="true"
      className={`${SIZE_CLASSES[size]} shrink-0 rounded-full bg-slate-100 border border-slate-200 text-slate-700 font-semibold flex items-center justify-center select-none`}
    >
      {getInitials(name)}
    </div>
  );
}
