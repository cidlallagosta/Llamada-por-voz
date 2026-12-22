import { Mic, Phone, Square } from 'lucide-react';

interface VoiceIconButtonProps {
  isListening: boolean;
  isSpeechActive: boolean;
  disabled?: boolean;
  onPress: () => void;
}

export function VoiceIconButton({
  isListening,
  isSpeechActive,
  disabled = false,
  onPress,
}: VoiceIconButtonProps) {
  return (
    <div className="relative inline-flex items-center justify-center">
      {isListening && (
        <>
          <span
            aria-hidden="true"
            className={`absolute inset-0 rounded-full border-2 border-emerald-400/50 transition-transform duration-300 ${
              isSpeechActive ? 'scale-[1.35] opacity-70' : 'scale-[1.22] opacity-40 animate-ping'
            }`}
          />
          <span
            aria-hidden="true"
            className={`absolute inset-0 rounded-full bg-emerald-500/15 transition-transform duration-200 ${
              isSpeechActive ? 'scale-[1.18]' : 'scale-[1.1]'
            }`}
          />
        </>
      )}

      <button
        type="button"
        onClick={onPress}
        disabled={disabled}
        aria-label={isListening ? 'Detener escucha por voz' : 'Pulsar icono para hablar y llamar'}
        aria-pressed={isListening}
        className={`relative z-10 flex h-28 w-28 sm:h-32 sm:w-32 flex-col items-center justify-center rounded-full shadow-lg transition-all duration-150 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-emerald-600 active:scale-[0.96] disabled:opacity-50 disabled:cursor-not-allowed ${
          isListening
            ? 'bg-slate-900 text-white shadow-slate-900/20 ring-4 ring-emerald-500/30'
            : 'bg-emerald-600 text-white hover:bg-emerald-700 shadow-emerald-900/20'
        }`}
      >
        {isListening ? (
          <>
            <Square className="h-7 w-7 fill-current mb-1" />
            <span className="text-xs font-semibold tracking-tight whitespace-nowrap">
              Detener
            </span>
          </>
        ) : (
          <>
            <div className="relative flex items-center justify-center mb-1">
              <Phone className="h-9 w-9 stroke-[2.2]" />
              <Mic className="h-4 w-4 absolute -top-1 -right-2.5 text-emerald-100 stroke-[2.5]" />
            </div>
            <span className="text-xs font-semibold tracking-tight whitespace-nowrap">
              Nombrar
            </span>
          </>
        )}
      </button>
    </div>
  );
}
