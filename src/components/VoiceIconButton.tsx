import { Mic, Phone, Square } from 'lucide-react';

interface VoiceIconButtonProps {
  isListening: boolean;
  isSpeechActive: boolean;
  disabled?: boolean;
  isNight?: boolean;
  isPortrait?: boolean;
  onPress: () => void;
}

export function VoiceIconButton({
  isListening,
  isSpeechActive,
  disabled = false,
  isNight = false,
  isPortrait = false,
  onPress,
}: VoiceIconButtonProps) {
  return (
    <div className="relative inline-flex items-center justify-center">
      {isListening && (
        <>
          <span
            aria-hidden="true"
            className={`absolute inset-0 rounded-full border-4 transition-transform duration-300 ${
              isNight ? 'border-emerald-400/70' : 'border-emerald-500/60'
            } ${
              isSpeechActive ? 'scale-[1.3] opacity-80' : 'scale-[1.18] opacity-50 animate-ping'
            }`}
          />
          <span
            aria-hidden="true"
            className={`absolute inset-0 rounded-full transition-transform duration-200 ${
              isNight ? 'bg-emerald-400/20' : 'bg-emerald-500/15'
            } ${isSpeechActive ? 'scale-[1.14]' : 'scale-[1.08]'}`}
          />
        </>
      )}

      <button
        type="button"
        onClick={onPress}
        disabled={disabled}
        aria-label={isListening ? 'Detener escucha por voz' : 'Pulsar icono gigante para hablar y llamar'}
        aria-pressed={isListening}
        className={`relative z-10 flex flex-col items-center justify-center rounded-full shadow-xl transition-all duration-150 focus-visible:outline-4 focus-visible:outline-offset-4 focus-visible:outline-emerald-400 active:scale-[0.96] disabled:opacity-50 disabled:cursor-not-allowed ${
          isPortrait ? 'h-36 w-36' : 'h-56 w-56'
        } ${
          isListening
            ? isNight
              ? 'bg-red-600 text-white shadow-red-950/60 ring-4 ring-red-400/60'
              : 'bg-slate-950 text-white shadow-slate-900/30 ring-4 ring-emerald-500/40'
            : isNight
            ? 'bg-emerald-500 text-slate-950 hover:bg-emerald-400 shadow-emerald-950/60 ring-4 ring-emerald-300/40'
            : 'bg-emerald-600 text-white hover:bg-emerald-700 shadow-emerald-900/25'
        }`}
      >
        {isListening ? (
          <>
            <Square className={`${isPortrait ? 'h-9 w-9 mb-1.5' : 'h-12 w-12 mb-2'} fill-current`} />
            <span className={`${isPortrait ? 'text-base' : 'text-xl'} font-extrabold tracking-tight whitespace-nowrap`}>
              Detener
            </span>
          </>
        ) : (
          <>
            <div className={`relative flex items-center justify-center ${isPortrait ? 'mb-1.5' : 'mb-2'}`}>
              <Phone className={`${isPortrait ? 'h-11 w-11' : 'h-16 w-16'} stroke-[2.4]`} />
              <Mic
                className={`${isPortrait ? 'h-5 w-5 -top-1 -right-3' : 'h-7 w-7 -top-2 -right-4'} absolute stroke-[2.8] ${
                  isNight ? 'text-slate-950' : 'text-emerald-100'
                }`}
              />
            </div>
            <span className={`${isPortrait ? 'text-base' : 'text-xl'} font-extrabold tracking-tight whitespace-nowrap`}>
              Hablar
            </span>
          </>
        )}
      </button>
    </div>
  );
}
