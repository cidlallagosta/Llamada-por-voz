import settingsGradle from '../../android/settings.gradle.kts?raw';
import rootGradle from '../../android/build.gradle.kts?raw';
import gradleProperties from '../../android/gradle.properties?raw';
import appGradle from '../../android/app/build.gradle.kts?raw';
import androidManifest from '../../android/app/src/main/AndroidManifest.xml?raw';
import stringsXml from '../../android/app/src/main/res/values/strings.xml?raw';
import colorsXml from '../../android/app/src/main/res/values/colors.xml?raw';
import nightColorsXml from '../../android/app/src/main/res/values-night/colors.xml?raw';
import themesXml from '../../android/app/src/main/res/values/themes.xml?raw';
import voiceButtonXml from '../../android/app/src/main/res/drawable/bg_voice_button.xml?raw';
import voiceButtonListeningXml from '../../android/app/src/main/res/drawable/bg_voice_button_listening.xml?raw';
import cardPanelXml from '../../android/app/src/main/res/drawable/bg_card_panel.xml?raw';
import topButtonXml from '../../android/app/src/main/res/drawable/bg_top_button.xml?raw';
import modePillActiveXml from '../../android/app/src/main/res/drawable/bg_mode_pill_active.xml?raw';
import modePillActiveOrangeXml from '../../android/app/src/main/res/drawable/bg_mode_pill_active_orange.xml?raw';
import modePillInactiveXml from '../../android/app/src/main/res/drawable/bg_mode_pill_inactive.xml?raw';
import searchBoxXml from '../../android/app/src/main/res/drawable/bg_search_box.xml?raw';
import keypadKeyXml from '../../android/app/src/main/res/drawable/bg_keypad_key.xml?raw';
import callActionXml from '../../android/app/src/main/res/drawable/bg_call_action.xml?raw';
import deleteActionXml from '../../android/app/src/main/res/drawable/bg_delete_action.xml?raw';
import contactCardBgXml from '../../android/app/src/main/res/drawable/bg_contact_card.xml?raw';
import contactCardSelectedBgXml from '../../android/app/src/main/res/drawable/bg_contact_card_selected.xml?raw';
import icMicLargeXml from '../../android/app/src/main/res/drawable/ic_mic_large.xml?raw';
import icBluetoothXml from '../../android/app/src/main/res/drawable/ic_bluetooth.xml?raw';
import icThemeXml from '../../android/app/src/main/res/drawable/ic_theme.xml?raw';
import icContactsXml from '../../android/app/src/main/res/drawable/ic_contacts.xml?raw';
import icSettingsXml from '../../android/app/src/main/res/drawable/ic_settings.xml?raw';
import icSearchXml from '../../android/app/src/main/res/drawable/ic_search.xml?raw';
import icCloseXml from '../../android/app/src/main/res/drawable/ic_close.xml?raw';
import icPhoneCallXml from '../../android/app/src/main/res/drawable/ic_phone_call.xml?raw';
import icBackspaceXml from '../../android/app/src/main/res/drawable/ic_backspace.xml?raw';
import otaBubbleBgXml from '../../android/app/src/main/res/drawable/bg_ota_bubble.xml?raw';
import filePathsXml from '../../android/app/src/main/res/xml/file_paths.xml?raw';
import voiceInteractionServiceXml from '../../android/app/src/main/res/xml/voice_interaction_service.xml?raw';
import activityMainXml from '../../android/app/src/main/res/layout/activity_main.xml?raw';
import activityMainLandXml from '../../android/app/src/main/res/layout-land/activity_main.xml?raw';
import itemContactCardXml from '../../android/app/src/main/res/layout/item_contact_card.xml?raw';
import viewOtaBubbleXml from '../../android/app/src/main/res/layout/view_ota_bubble.xml?raw';
import dialogSettingsXml from '../../android/app/src/main/res/layout/dialog_settings.xml?raw';
import mainActivityKt from '../../android/app/src/main/java/com/vozagenda/app/MainActivity.kt?raw';
import voiceAssistServicesKt from '../../android/app/src/main/java/com/vozagenda/app/VoiceAssistServices.kt?raw';

interface ZipEntryInput {
  path: string;
  content: string | Uint8Array;
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let j = 0; j < 8; j++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function buildZipBlob(entries: ZipEntryInput[]): Blob {
  const encoder = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = encoder.encode(entry.path);
    const dataBytes =
      entry.content instanceof Uint8Array ? entry.content : encoder.encode(entry.content);
    const crc = crc32(dataBytes);

    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(localHeader.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true); // UTF-8
    lv.setUint16(8, 0, true); // STORE
    lv.setUint16(10, 0, true);
    lv.setUint16(12, 0, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, dataBytes.length, true);
    lv.setUint32(22, dataBytes.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    localHeader.set(nameBytes, 30);

    localParts.push(localHeader, dataBytes);

    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(centralHeader.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, dataBytes.length, true);
    cv.setUint32(24, dataBytes.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    centralHeader.set(nameBytes, 46);

    centralParts.push(centralHeader);
    offset += localHeader.length + dataBytes.length;
  }

  let centralSize = 0;
  for (const part of centralParts) {
    centralSize += part.length;
  }

  const endRecord = new Uint8Array(22);
  const ev = new DataView(endRecord.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  return new Blob([...localParts, ...centralParts, endRecord] as BlobPart[], {
    type: 'application/zip',
  });
}

export async function downloadAndroidProjectZip(): Promise<void> {
  const entries: ZipEntryInput[] = [
    { path: 'LlamadaPorVoz-Android/settings.gradle.kts', content: settingsGradle },
    { path: 'LlamadaPorVoz-Android/build.gradle.kts', content: rootGradle },
    { path: 'LlamadaPorVoz-Android/gradle.properties', content: gradleProperties },
    { path: 'LlamadaPorVoz-Android/app/build.gradle.kts', content: appGradle },
    { path: 'LlamadaPorVoz-Android/app/src/main/AndroidManifest.xml', content: androidManifest },
    { path: 'LlamadaPorVoz-Android/app/src/main/res/values/strings.xml', content: stringsXml },
    { path: 'LlamadaPorVoz-Android/app/src/main/res/values/colors.xml', content: colorsXml },
    { path: 'LlamadaPorVoz-Android/app/src/main/res/values-night/colors.xml', content: nightColorsXml },
    { path: 'LlamadaPorVoz-Android/app/src/main/res/values/themes.xml', content: themesXml },
    { path: 'LlamadaPorVoz-Android/app/src/main/res/drawable/bg_voice_button.xml', content: voiceButtonXml },
    { path: 'LlamadaPorVoz-Android/app/src/main/res/drawable/bg_voice_button_listening.xml', content: voiceButtonListeningXml },
    { path: 'LlamadaPorVoz-Android/app/src/main/res/drawable/bg_card_panel.xml', content: cardPanelXml },
    { path: 'LlamadaPorVoz-Android/app/src/main/res/drawable/bg_top_button.xml', content: topButtonXml },
    { path: 'LlamadaPorVoz-Android/app/src/main/res/drawable/bg_mode_pill_active.xml', content: modePillActiveXml },
    { path: 'LlamadaPorVoz-Android/app/src/main/res/drawable/bg_mode_pill_active_orange.xml', content: modePillActiveOrangeXml },
    { path: 'LlamadaPorVoz-Android/app/src/main/res/drawable/bg_mode_pill_inactive.xml', content: modePillInactiveXml },
    { path: 'LlamadaPorVoz-Android/app/src/main/res/drawable/bg_search_box.xml', content: searchBoxXml },
    { path: 'LlamadaPorVoz-Android/app/src/main/res/drawable/bg_keypad_key.xml', content: keypadKeyXml },
    { path: 'LlamadaPorVoz-Android/app/src/main/res/drawable/bg_call_action.xml', content: callActionXml },
    { path: 'LlamadaPorVoz-Android/app/src/main/res/drawable/bg_delete_action.xml', content: deleteActionXml },
    { path: 'LlamadaPorVoz-Android/app/src/main/res/drawable/bg_contact_card.xml', content: contactCardBgXml },
    { path: 'LlamadaPorVoz-Android/app/src/main/res/drawable/bg_contact_card_selected.xml', content: contactCardSelectedBgXml },
    { path: 'LlamadaPorVoz-Android/app/src/main/res/drawable/ic_mic_large.xml', content: icMicLargeXml },
    { path: 'LlamadaPorVoz-Android/app/src/main/res/drawable/ic_bluetooth.xml', content: icBluetoothXml },
    { path: 'LlamadaPorVoz-Android/app/src/main/res/drawable/ic_theme.xml', content: icThemeXml },
    { path: 'LlamadaPorVoz-Android/app/src/main/res/drawable/ic_contacts.xml', content: icContactsXml },
    { path: 'LlamadaPorVoz-Android/app/src/main/res/drawable/ic_settings.xml', content: icSettingsXml },
    { path: 'LlamadaPorVoz-Android/app/src/main/res/drawable/ic_search.xml', content: icSearchXml },
    { path: 'LlamadaPorVoz-Android/app/src/main/res/drawable/ic_close.xml', content: icCloseXml },
    { path: 'LlamadaPorVoz-Android/app/src/main/res/drawable/ic_phone_call.xml', content: icPhoneCallXml },
    { path: 'LlamadaPorVoz-Android/app/src/main/res/drawable/ic_backspace.xml', content: icBackspaceXml },
    { path: 'LlamadaPorVoz-Android/app/src/main/res/drawable/bg_ota_bubble.xml', content: otaBubbleBgXml },
    { path: 'LlamadaPorVoz-Android/app/src/main/res/xml/file_paths.xml', content: filePathsXml },
    { path: 'LlamadaPorVoz-Android/app/src/main/res/xml/voice_interaction_service.xml', content: voiceInteractionServiceXml },
    { path: 'LlamadaPorVoz-Android/app/src/main/res/layout/activity_main.xml', content: activityMainXml },
    { path: 'LlamadaPorVoz-Android/app/src/main/res/layout-land/activity_main.xml', content: activityMainLandXml },
    { path: 'LlamadaPorVoz-Android/app/src/main/res/layout/item_contact_card.xml', content: itemContactCardXml },
    { path: 'LlamadaPorVoz-Android/app/src/main/res/layout/view_ota_bubble.xml', content: viewOtaBubbleXml },
    { path: 'LlamadaPorVoz-Android/app/src/main/res/layout/dialog_settings.xml', content: dialogSettingsXml },
    { path: 'LlamadaPorVoz-Android/app/src/main/java/com/vozagenda/app/MainActivity.kt', content: mainActivityKt },
    { path: 'LlamadaPorVoz-Android/app/src/main/java/com/vozagenda/app/VoiceAssistServices.kt', content: voiceAssistServicesKt },
  ];

  try {
    const iconRes = await fetch('/pwa-192x192.png');
    if (iconRes.ok) {
      const iconBytes = new Uint8Array(await iconRes.arrayBuffer());
      entries.push({
        path: 'LlamadaPorVoz-Android/app/src/main/res/mipmap-xxxhdpi/ic_launcher.png',
        content: iconBytes,
      });
    }
  } catch {
    // Continue zip export even if icon fetch fails offline
  }

  const blob = buildZipBlob(entries);
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'LlamadaPorVoz-Android.zip';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
