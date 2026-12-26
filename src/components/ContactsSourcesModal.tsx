import { useRef, useState } from 'react';
import {
  Bluetooth,
  Check,
  FileUp,
  MessageCircle,
  MessageSquare,
  Phone,
  PhoneCall,
  Plus,
  RefreshCw,
  Share2,
  Smartphone,
  Trash2,
  X,
} from 'lucide-react';
import { CallAppTarget, ContactItem } from '../types/contacts';
import {
  createManualContact,
  isContactPickerSupported,
  parseVCardContacts,
  pickDeviceContacts,
} from '../services/externalContacts';

interface ContactsSourcesModalProps {
  isOpen: boolean;
  onClose: () => void;
  isGoogleConnected: boolean;
  googleContactsCount: number;
  localContactsCount: number;
  preferredCallApp: CallAppTarget;
  onChangePreferredCallApp: (target: CallAppTarget) => void;
  onConnectGoogle: () => void;
  onSyncGoogle: () => void;
  onImportLocalContacts: (items: ContactItem[], label: string) => void;
  onClearLocalContacts: () => void;
}

export function ContactsSourcesModal({
  isOpen,
  onClose,
  isGoogleConnected,
  googleContactsCount,
  localContactsCount,
  preferredCallApp,
  onChangePreferredCallApp,
  onConnectGoogle,
  onSyncGoogle,
  onImportLocalContacts,
  onClearLocalContacts,
}: ContactsSourcesModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  const [manualName, setManualName] = useState('');
  const [manualPhone, setManualPhone] = useState('');
  const [manualLabel, setManualLabel] = useState('Móvil');

  const pickerAvailable = isContactPickerSupported();

  if (!isOpen) return null;

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setIsBusy(true);
    setFeedback(null);
    try {
      const text = await file.text();
      const parsed = parseVCardContacts(text);
      if (parsed.length === 0) {
        setFeedback({
          type: 'error',
          text: 'No se encontraron contactos con número de teléfono en ese archivo .vcf.',
        });
        return;
      }
      onImportLocalContacts(parsed, `archivo ${file.name}`);
      setFeedback({
        type: 'ok',
        text: `Se importaron ${parsed.length} contactos desde «${file.name}».`,
      });
    } catch {
      setFeedback({
        type: 'error',
        text: 'No se pudo leer el archivo seleccionado. Usa un archivo .vcf (vCard).',
      });
    } finally {
      setIsBusy(false);
    }
  };

  const handleDevicePick = async () => {
    setIsBusy(true);
    setFeedback(null);
    try {
      const picked = await pickDeviceContacts();
      if (picked.length === 0) {
        setFeedback({
          type: 'error',
          text: 'No se seleccionó ningún contacto con número de teléfono.',
        });
        return;
      }
      onImportLocalContacts(picked, 'agenda del dispositivo');
      setFeedback({
        type: 'ok',
        text: `Se añadieron ${picked.length} contactos desde tu dispositivo.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'No se pudo acceder al selector de contactos del dispositivo.',
      });
    } finally {
      setIsBusy(false);
    }
  };

  const handleAddManual = (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const created = createManualContact(manualName, manualPhone, manualLabel);
    if (!created) {
      setFeedback({
        type: 'error',
        text: 'Introduce un nombre y un número de teléfono válido.',
      });
      return;
    }
    onImportLocalContacts([created], 'contacto manual');
    setManualName('');
    setManualPhone('');
    setFeedback({
      type: 'ok',
      text: `Se añadió «${created.displayName}» a tu agenda.`,
    });
  };

  const callTargets: Array<{
    id: CallAppTarget;
    label: string;
    hint: string;
    icon: typeof Phone;
  }> = [
    { id: 'phone', label: 'Teléfono / BT', hint: 'Predeterminada', icon: Phone },
    { id: 'google_dialer', label: 'Google Teléfono', hint: 'App de Google', icon: PhoneCall },
    { id: 'truecaller', label: 'Truecaller', hint: 'Llamada Truecaller', icon: PhoneCall },
    { id: 'callapp', label: 'CallApp', hint: 'Llamada CallApp', icon: PhoneCall },
    { id: 'car_bt', label: 'BT Coche', hint: 'MCU manos libres', icon: Bluetooth },
    { id: 'chooser', label: 'Elegir app', hint: 'Preguntar sistema', icon: Share2 },
    { id: 'whatsapp', label: 'WhatsApp', hint: 'Chat / llamada', icon: MessageCircle },
    { id: 'sms', label: 'SMS', hint: 'Mensaje directo', icon: MessageSquare },
  ];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="sources-modal-title"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 backdrop-blur-sm p-4"
    >
      <div className="w-full max-w-lg max-h-[92vh] overflow-y-auto rounded-3xl bg-white border border-slate-200 p-6 shadow-xl space-y-6 text-left">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="sources-modal-title" className="text-lg font-bold text-slate-900">
              Agendas y apps de llamada
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Conecta Google Contacts, importa cualquier agenda (.vcf) o elige cómo llamar
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar configuración"
            className="min-h-[44px] min-w-[44px] -mr-2 -mt-2 flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {feedback && (
          <div
            role="status"
            className={`px-4 py-3 rounded-2xl text-xs font-medium flex items-center justify-between gap-3 ${
              feedback.type === 'ok'
                ? 'bg-emerald-50 border border-emerald-200 text-emerald-900'
                : 'bg-amber-50 border border-amber-200 text-amber-900'
            }`}
          >
            <span>{feedback.text}</span>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              aria-label="Cerrar aviso"
              className="p-1 opacity-70 hover:opacity-100"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* Default Calling App */}
        <div className="space-y-2.5">
          <h3 className="text-sm font-semibold text-slate-900">
            Aplicación para realizar la llamada o contacto
          </h3>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {callTargets.map((item) => {
              const Icon = item.icon;
              const active = preferredCallApp === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onChangePreferredCallApp(item.id)}
                  aria-pressed={active}
                  className={`flex flex-col items-center justify-center gap-1 p-2.5 min-h-[72px] rounded-2xl border text-center transition-colors ${
                    active
                      ? 'bg-emerald-50 border-emerald-500 text-emerald-900'
                      : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <Icon className={`h-4 w-4 ${active ? 'text-emerald-700' : 'text-slate-500'}`} />
                  <span className="text-xs font-semibold leading-tight">{item.label}</span>
                  <span className="text-[11px] text-slate-500 leading-tight">{item.hint}</span>
                </button>
              );
            })}
          </div>
          <p className="text-[11px] text-slate-500 leading-relaxed">
            En unidades Android (como SC9863A), elegir Truecaller, Google Teléfono, CallApp o BT
            Coche envía el número mediante enlace directo (<span className="font-mono">intent://</span>)
            con respaldo automático a <span className="font-mono">tel:</span>. En la APK nativa puedes
            elegir cualquier app instalada para llamadas Bluetooth.
          </p>
        </div>

        {/* Connected Contact Sources */}
        <div className="space-y-3 border-t border-slate-100 pt-5">
          <h3 className="text-sm font-semibold text-slate-900">Orígenes de contactos</h3>

          {/* Google Contacts */}
          <div className="flex items-center justify-between gap-3 p-3.5 rounded-2xl bg-slate-50 border border-slate-200">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-slate-900">Google Contacts</p>
              <p className="text-xs text-slate-500 tabular-nums">
                {isGoogleConnected
                  ? `Conectado · ${googleContactsCount} contactos`
                  : 'Sin conectar'}
              </p>
            </div>
            {isGoogleConnected ? (
              <button
                type="button"
                onClick={onSyncGoogle}
                className="inline-flex items-center gap-1.5 min-h-[40px] px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-100 whitespace-nowrap"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Sincronizar</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onConnectGoogle}
                className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-xl bg-emerald-600 text-xs font-semibold text-white hover:bg-emerald-700 whitespace-nowrap"
              >
                <Check className="h-3.5 w-3.5" />
                <span>Conectar</span>
              </button>
            )}
          </div>

          {/* File import .vcf (Google, Samsung, iCloud, Outlook, Xiaomi...) */}
          <div className="flex items-center justify-between gap-3 p-3.5 rounded-2xl bg-slate-50 border border-slate-200">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-slate-900">Importar archivo .vcf (vCard)</p>
              <p className="text-xs text-slate-500">
                Compatible con Google, Samsung, iCloud, Outlook y cualquier agenda
              </p>
            </div>
            <input
              ref={fileInputRef}
              type="file"
              accept=".vcf,.vcard,text/vcard,text/x-vcard"
              onChange={handleFileChange}
              className="hidden"
            />
            <button
              type="button"
              disabled={isBusy}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-800 hover:bg-slate-100 whitespace-nowrap disabled:opacity-50"
            >
              <FileUp className="h-3.5 w-3.5 text-emerald-600" />
              <span>Elegir .vcf</span>
            </button>
          </div>

          {/* Browser Contact Picker API (Android Chrome) */}
          <div className="flex items-center justify-between gap-3 p-3.5 rounded-2xl bg-slate-50 border border-slate-200">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-slate-900">Agenda del dispositivo</p>
              <p className="text-xs text-slate-500">
                {pickerAvailable
                  ? 'Selecciona contactos directamente desde tu móvil'
                  : 'Disponible en Chrome para Android (o usa archivo .vcf)'}
              </p>
            </div>
            <button
              type="button"
              disabled={isBusy || !pickerAvailable}
              onClick={handleDevicePick}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-800 hover:bg-slate-100 whitespace-nowrap disabled:opacity-45 disabled:cursor-not-allowed"
            >
              <Smartphone className="h-3.5 w-3.5 text-emerald-600" />
              <span>Elegir</span>
            </button>
          </div>
        </div>

        {/* Add Manual Contact */}
        <form onSubmit={handleAddManual} className="space-y-3 border-t border-slate-100 pt-5">
          <h3 className="text-sm font-semibold text-slate-900">Añadir contacto manualmente</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <input
              type="text"
              value={manualName}
              onChange={(e) => setManualName(e.target.value)}
              placeholder="Nombre (ej. María López)"
              className="h-11 px-3.5 rounded-xl bg-slate-50 border border-slate-200 text-sm text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-emerald-600 focus:outline-none"
            />
            <input
              type="tel"
              value={manualPhone}
              onChange={(e) => setManualPhone(e.target.value)}
              placeholder="Teléfono (ej. +34 600 123 456)"
              className="h-11 px-3.5 rounded-xl bg-slate-50 border border-slate-200 text-sm font-mono text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:bg-white focus:border-emerald-600 focus:outline-none"
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <select
              value={manualLabel}
              onChange={(e) => setManualLabel(e.target.value)}
              aria-label="Etiqueta del número"
              className="h-10 px-3 rounded-xl bg-slate-50 border border-slate-200 text-xs font-medium text-slate-700 focus:border-emerald-600 focus:outline-none"
            >
              <option value="Móvil">Móvil</option>
              <option value="Casa">Casa</option>
              <option value="Trabajo">Trabajo</option>
              <option value="Otro">Otro</option>
            </select>

            <button
              type="submit"
              className="inline-flex items-center gap-1.5 min-h-[40px] px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 transition-colors"
            >
              <Plus className="h-4 w-4" />
              <span>Añadir contacto</span>
            </button>
          </div>
        </form>

        {/* Local contacts cleanup */}
        {localContactsCount > 0 && (
          <div className="flex items-center justify-between gap-3 border-t border-slate-100 pt-4 text-xs text-slate-600">
            <span className="tabular-nums">
              {localContactsCount} contactos importados/manuales guardados en este dispositivo
            </span>
            <button
              type="button"
              onClick={() => {
                onClearLocalContacts();
                setFeedback({
                  type: 'ok',
                  text: 'Se eliminaron los contactos locales guardados en este dispositivo.',
                });
              }}
              className="inline-flex items-center gap-1 text-red-600 hover:text-red-700 font-semibold whitespace-nowrap min-h-[36px] px-2"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Borrar locales</span>
            </button>
          </div>
        )}

        <button
          type="button"
          onClick={onClose}
          className="w-full min-h-[44px] rounded-xl bg-slate-900 text-white text-sm font-semibold hover:bg-slate-800 transition-colors"
        >
          Listo
        </button>
      </div>
    </div>
  );
}
