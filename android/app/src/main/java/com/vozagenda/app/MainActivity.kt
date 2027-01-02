package com.vozagenda.app

import android.Manifest
import android.app.SearchManager
import android.bluetooth.BluetoothManager
import android.bluetooth.BluetoothProfile
import android.content.BroadcastReceiver
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ActivityInfo
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.ToneGenerator
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.provider.ContactsContract
import android.provider.Settings
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.telephony.TelephonyManager
import android.text.Editable
import android.text.InputType
import android.text.TextWatcher
import android.view.KeyEvent
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.widget.BaseAdapter
import android.widget.Button
import android.widget.EditText
import android.widget.ImageButton
import android.widget.ImageView
import android.widget.ListView
import android.widget.ProgressBar
import android.widget.RadioGroup
import android.widget.TextView
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.appcompat.app.AppCompatDelegate
import androidx.appcompat.widget.SwitchCompat
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import org.json.JSONObject
import java.io.BufferedReader
import java.io.File
import java.io.FileOutputStream
import java.io.InputStreamReader
import java.io.PrintWriter
import java.io.StringWriter
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.text.Normalizer
import java.util.Locale
import java.util.concurrent.Executors

data class PhoneContact(
    val name: String,
    val number: String,
    val normalizedName: String,
    val phoneticName: String
) {
    override fun toString(): String = "$name\n$number"
}

data class DialerAppOption(
    val packageName: String,
    val label: String
)

class ContactCardAdapter(
    private val context: Context,
    private val items: List<PhoneContact>,
    private val onCallClick: (PhoneContact) -> Unit
) : BaseAdapter() {
    var selectedPosition: Int = -1

    override fun getCount(): Int = items.size
    override fun getItem(position: Int): PhoneContact = items[position]
    override fun getItemId(position: Int): Long = position.toLong()

    override fun getView(position: Int, convertView: View?, parent: ViewGroup?): View {
        val view = convertView ?: LayoutInflater.from(context)
            .inflate(R.layout.item_contact_card, parent, false)
        val contact = items[position]

        val cardRoot = view.findViewById<View>(R.id.contactCardRoot)
        val tvInitials = view.findViewById<TextView>(R.id.tvContactInitials)
        val tvName = view.findViewById<TextView>(R.id.tvContactName)
        val tvNumber = view.findViewById<TextView>(R.id.tvContactNumber)
        val btnCall = view.findViewById<ImageButton>(R.id.btnCardCall)

        cardRoot.setBackgroundResource(
            if (position == selectedPosition) R.drawable.bg_contact_card_selected
            else R.drawable.bg_contact_card
        )

        val parts = contact.name.trim().split(Regex("\\s+")).filter { it.isNotEmpty() }
        val initials = when {
            parts.isEmpty() -> "?"
            parts.size == 1 -> parts[0].take(2).uppercase(Locale.ROOT)
            else -> "${parts[0].first()}${parts.last().first()}".uppercase(Locale.ROOT)
        }
        tvInitials.text = initials
        tvName.text = contact.name
        tvNumber.text = contact.number

        view.setOnClickListener { onCallClick(contact) }
        btnCall.setOnClickListener { onCallClick(contact) }
        return view
    }
}

class MainActivity : AppCompatActivity() {

    private lateinit var tvStatus: TextView
    private lateinit var tvTranscript: TextView
    private lateinit var tvVoiceHint: TextView
    private lateinit var tvDialDisplay: TextView
    private lateinit var btnVoice: View
    private lateinit var tvVoiceLabel: TextView
    private lateinit var btnPickCallApp: Button
    private lateinit var btnOpenContacts: Button
    private lateinit var btnSettings: Button
    private lateinit var btnTheme: Button
    private lateinit var btnCancelCall: Button
    private lateinit var btnModeDirect: Button
    private lateinit var btnModeChooser: Button
    private lateinit var btnModeWhatsApp: Button
    private lateinit var btnClearSearch: ImageButton
    private lateinit var keypadContainer: View
    private lateinit var contactsContainer: View
    private lateinit var btnBackToKeypad: Button
    private lateinit var btnSystemContacts: Button
    private lateinit var etSearch: EditText
    private lateinit var lvContacts: ListView

    // OTA floating bubble views
    private lateinit var otaBubbleContainer: View
    private lateinit var otaBubbleClickArea: View
    private lateinit var tvOtaMessage: TextView
    private lateinit var btnOtaClose: ImageButton
    private lateinit var otaProgressRow: View
    private lateinit var pbOtaProgress: ProgressBar
    private lateinit var tvOtaPercent: TextView

    private val allContacts = mutableListOf<PhoneContact>()
    private val visibleContacts = mutableListOf<PhoneContact>()
    private lateinit var adapter: ContactCardAdapter

    private var selectedCallMode = CALL_MODE_DIRECT
    private var showingContactsMode = false
    private val dialedNumber = StringBuilder()

    private var lastOrientation: Int = Configuration.ORIENTATION_UNDEFINED
    private var activeSettingsDialog: AlertDialog? = null

    // OTA updater state (preserved across live orientation/mode changes)
    private var lastAutoUpdateCheckMs: Long = 0L
    private var availableReleaseTag: String? = null
    private var availableApkUrl: String? = null
    private var availableHtmlUrl: String? = null
    private var otaDismissedForTag: String? = null
    private var otaDownloading: Boolean = false
    private var otaProgressPercent: Int = 0
    private var otaProgressIndeterminate: Boolean = false
    private var otaProgressLabel: String = "0%"
    private var otaMessageText: String = ""
    private var pendingInstallApk: File? = null

    private lateinit var audioManager: AudioManager
    private var audioFocusRequest: AudioFocusRequest? = null
    private var tts: TextToSpeech? = null
    private var isTtsReady = false

    private var speechRecognizer: SpeechRecognizer? = null
    private var isListening = false
    private var hasAutoStarted = false
    private var pendingVoiceTrigger = false
    private var pendingVoiceQuery: String? = null
    private var isDisambiguatingVoice = false
    private var selectedContactIndex = -1
    private var activeToneGenerator: ToneGenerator? = null

    private val mainHandler = Handler(Looper.getMainLooper())
    private var pendingCallRunnable: Runnable? = null
    private var pendingVoiceRunnable: Runnable? = null

    private val ioExecutor = Executors.newSingleThreadExecutor()

    // ACC OFF / ACC ON lifecycle receiver for SC9863A head units
    private val accScreenReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            when (intent?.action) {
                Intent.ACTION_SCREEN_OFF -> {
                    appendInternalLog("ACC OFF / SCREEN_OFF: liberando micrófono y foco de audio")
                    cancelPendingCall()
                    releaseVoiceAndAudioFocus()
                }
                Intent.ACTION_SCREEN_ON -> {
                    if (!isListening && pendingCallRunnable == null) {
                        tvStatus.text = buildReadyStatusText()
                    }
                }
            }
        }
    }

    private val speechIntentLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        abandonVoiceAudioFocus()
        if (result.resultCode == RESULT_OK) {
            val spoken = result.data
                ?.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS)
                ?.firstOrNull()
                .orEmpty()
            if (spoken.isNotBlank()) {
                handleSpokenName(spoken)
            }
        }
    }

    private val unknownSourcesLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) {
        val apk = pendingInstallApk
        if (apk != null && apk.exists()) {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O || packageManager.canRequestPackageInstalls()) {
                launchApkInstaller(apk)
            } else {
                otaMessageText = "Autoriza instalar apps desconocidas — Pulsa para continuar"
                syncOtaBubbleUi()
                Toast.makeText(
                    this,
                    "Permite 'Instalar apps desconocidas' para completar la actualización.",
                    Toast.LENGTH_LONG
                ).show()
            }
        }
    }

    private val permissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) { grants ->
        val contactsOk = grants[Manifest.permission.READ_CONTACTS] == true ||
            hasPermission(Manifest.permission.READ_CONTACTS)
        val audioOk = grants[Manifest.permission.RECORD_AUDIO] == true ||
            hasPermission(Manifest.permission.RECORD_AUDIO)

        if (contactsOk) {
            loadContacts {
                val query = pendingVoiceQuery
                if (!query.isNullOrBlank()) {
                    pendingVoiceQuery = null
                    pendingVoiceTrigger = false
                    hasAutoStarted = true
                    handleSpokenName(query)
                } else if (audioOk && pendingVoiceTrigger) {
                    pendingVoiceTrigger = false
                    hasAutoStarted = true
                    scheduleAutoVoiceListen(VOICE_AUTO_START_DELAY_MS, withBeep = true)
                } else if (audioOk && !hasAutoStarted) {
                    hasAutoStarted = true
                    if (SpeechRecognizer.isRecognitionAvailable(this)) {
                        startVoiceRecognition()
                    }
                }
            }
        } else {
            tvStatus.text = "Permiso de contactos necesario para leer tus agendas."
            val query = pendingVoiceQuery
            if (!query.isNullOrBlank()) {
                pendingVoiceQuery = null
                pendingVoiceTrigger = false
                handleSpokenName(query)
            } else if (audioOk && pendingVoiceTrigger) {
                pendingVoiceTrigger = false
                scheduleAutoVoiceListen(VOICE_AUTO_START_DELAY_MS, withBeep = true)
            }
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        applySavedNightMode()
        applyDisplayModeOrientation(getDisplayMode())
        super.onCreate(savedInstanceState)
        lastOrientation = resources.configuration.orientation
        setContentView(R.layout.activity_main)

        installCrashCollector()
        audioManager = getSystemService(Context.AUDIO_SERVICE) as AudioManager
        initTextToSpeech()

        val filter = IntentFilter().apply {
            addAction(Intent.ACTION_SCREEN_OFF)
            addAction(Intent.ACTION_SCREEN_ON)
        }
        registerReceiver(accScreenReceiver, filter)

        bindAndConfigureViews(
            preservedSearch = "",
            preservedStatus = "Listo para llamar por voz",
            preservedTranscript = ""
        )

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (pendingCallRunnable != null || pendingVoiceRunnable != null) {
                    cancelPendingCall()
                    tvStatus.text = "Llamada cancelada. Pulsa HABLAR."
                } else if (isDisambiguatingVoice) {
                    clearVoiceDisambiguation()
                    tvStatus.text = buildReadyStatusText()
                } else {
                    isEnabled = false
                    onBackPressedDispatcher.onBackPressed()
                    isEnabled = true
                }
            }
        })

        val initialVoiceQuery = extractVoiceQuery(intent)
        if (!initialVoiceQuery.isNullOrBlank()) {
            pendingVoiceQuery = initialVoiceQuery
        } else if (isVoiceCommandIntent(intent)) {
            pendingVoiceTrigger = true
        }

        ensurePermissionsAndStart()

        val prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        if (prefs.getBoolean(KEY_AUTO_UPDATES, true)) {
            checkGithubReleasesUpdate(silentIfUpToDate = true)
        }
    }

    override fun onResume() {
        super.onResume()
        val apk = pendingInstallApk
        if (apk != null && apk.exists() &&
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
            packageManager.canRequestPackageInstalls() &&
            otaMessageText.startsWith("Autoriza")
        ) {
            launchApkInstaller(apk)
        }

        val prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        if (prefs.getBoolean(KEY_AUTO_UPDATES, true) && !otaDownloading) {
            val now = System.currentTimeMillis()
            if (now - lastAutoUpdateCheckMs >= AUTO_UPDATE_THROTTLE_MS) {
                checkGithubReleasesUpdate(silentIfUpToDate = true)
            }
        }
    }

    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        if (newConfig.orientation != lastOrientation) {
            lastOrientation = newConfig.orientation
            val savedSearch = if (::etSearch.isInitialized) etSearch.text?.toString().orEmpty() else ""
            val savedStatus = if (::tvStatus.isInitialized) tvStatus.text?.toString().orEmpty() else "Listo para llamar por voz"
            val savedTranscript = if (::tvTranscript.isInitialized) tvTranscript.text?.toString().orEmpty() else ""
            val wasCancelVisible = ::btnCancelCall.isInitialized && btnCancelCall.visibility == View.VISIBLE

            activeSettingsDialog?.dismiss()
            activeSettingsDialog = null

            setContentView(R.layout.activity_main)
            bindAndConfigureViews(
                preservedSearch = savedSearch,
                preservedStatus = savedStatus,
                preservedTranscript = savedTranscript
            )
            btnCancelCall.visibility = if (wasCancelVisible) View.VISIBLE else View.GONE
            setVoiceButtonListeningState(isListening)
        }
    }

    private fun bindAndConfigureViews(
        preservedSearch: String,
        preservedStatus: String,
        preservedTranscript: String
    ) {
        tvStatus = findViewById(R.id.tvStatus)
        tvTranscript = findViewById(R.id.tvTranscript)
        tvVoiceHint = findViewById(R.id.tvVoiceHint)
        tvDialDisplay = findViewById(R.id.tvDialDisplay)
        btnVoice = findViewById(R.id.btnVoice)
        tvVoiceLabel = findViewById(R.id.tvVoiceLabel)
        btnPickCallApp = findViewById(R.id.btnPickCallApp)
        btnOpenContacts = findViewById(R.id.btnOpenContacts)
        btnSettings = findViewById(R.id.btnSettings)
        btnTheme = findViewById(R.id.btnTheme)
        btnCancelCall = findViewById(R.id.btnCancelCall)
        btnModeDirect = findViewById(R.id.btnModeDirect)
        btnModeChooser = findViewById(R.id.btnModeChooser)
        btnModeWhatsApp = findViewById(R.id.btnModeWhatsApp)
        btnClearSearch = findViewById(R.id.btnClearSearch)
        keypadContainer = findViewById(R.id.keypadContainer)
        contactsContainer = findViewById(R.id.contactsContainer)
        btnBackToKeypad = findViewById(R.id.btnBackToKeypad)
        btnSystemContacts = findViewById(R.id.btnSystemContacts)
        etSearch = findViewById(R.id.etSearch)
        lvContacts = findViewById(R.id.lvContacts)

        otaBubbleContainer = findViewById(R.id.otaBubbleContainer)
        otaBubbleClickArea = findViewById(R.id.otaBubbleClickArea)
        tvOtaMessage = findViewById(R.id.tvOtaMessage)
        btnOtaClose = findViewById(R.id.btnOtaClose)
        otaProgressRow = findViewById(R.id.otaProgressRow)
        pbOtaProgress = findViewById(R.id.pbOtaProgress)
        tvOtaPercent = findViewById(R.id.tvOtaPercent)

        otaBubbleClickArea.setOnClickListener {
            onOtaBubbleClicked()
        }
        btnOtaClose.setOnClickListener {
            if (!otaDownloading) {
                otaDismissedForTag = availableReleaseTag
                otaBubbleContainer.visibility = View.GONE
            } else {
                Toast.makeText(this, "Descarga en curso...", Toast.LENGTH_SHORT).show()
            }
        }

        tvStatus.text = preservedStatus
        tvTranscript.text = preservedTranscript
        tvDialDisplay.text = dialedNumber.toString()

        updateThemeButtonLabel()
        syncCallModeSelectionUi()
        updateVoiceAvailabilityHint()

        adapter = ContactCardAdapter(this, visibleContacts) { contact ->
            confirmAndPlaceCall(contact, speakConfirmation = false)
        }
        adapter.selectedPosition = selectedContactIndex
        lvContacts.adapter = adapter

        if (preservedSearch.isNotEmpty()) {
            etSearch.setText(preservedSearch)
            etSearch.setSelection(preservedSearch.length)
            btnClearSearch.visibility = View.VISIBLE
        } else {
            btnClearSearch.visibility = View.GONE
        }
        updateRightPanelVisibility()
        syncOtaBubbleUi()

        btnPickCallApp.setOnClickListener {
            showDialerPickerDialog()
        }

        btnTheme.setOnClickListener {
            toggleDayNightMode()
        }

        btnOpenContacts.setOnClickListener {
            clearVoiceDisambiguation()
            showingContactsMode = true
            filterList(etSearch.text?.toString().orEmpty())
            updateRightPanelVisibility()
        }

        btnBackToKeypad.setOnClickListener {
            clearVoiceDisambiguation()
            showingContactsMode = false
            etSearch.setText("")
            updateRightPanelVisibility()
        }

        btnSystemContacts.setOnClickListener {
            val openAgenda = Intent(Intent.ACTION_VIEW, ContactsContract.Contacts.CONTENT_URI)
            startActivity(Intent.createChooser(openAgenda, "Abrir agenda de contactos"))
        }

        btnModeDirect.setOnClickListener {
            selectedCallMode = CALL_MODE_DIRECT
            if (getPreferredDialerPkg() == DIALER_CHOOSER) {
                setPreferredDialerPkg(DIALER_AUTO)
            } else {
                updateCallModePillsUi()
                tvStatus.text = buildReadyStatusText()
            }
        }

        btnModeChooser.setOnClickListener {
            selectedCallMode = CALL_MODE_CHOOSER
            setPreferredDialerPkg(DIALER_CHOOSER)
        }

        btnModeWhatsApp.setOnClickListener {
            selectedCallMode = CALL_MODE_WHATSAPP
            updateCallModePillsUi()
            tvStatus.text = "${allContacts.size} contactos · Modo WhatsApp"
        }

        btnClearSearch.setOnClickListener {
            clearVoiceDisambiguation()
            etSearch.setText("")
            showingContactsMode = false
            updateRightPanelVisibility()
        }

        setupKeypad()

        btnSettings.setOnClickListener {
            showSettingsDialog()
        }

        btnCancelCall.setOnClickListener {
            cancelPendingCall()
            tvStatus.text = "Llamada cancelada. Pulsa HABLAR."
        }

        btnVoice.setOnClickListener {
            cancelPendingCall()
            if (isListening) {
                stopVoiceRecognition()
            } else {
                startVoiceRecognition()
            }
        }

        etSearch.addTextChangedListener(object : TextWatcher {
            override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) {}
            override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) {
                val query = s?.toString().orEmpty()
                btnClearSearch.visibility = if (query.isEmpty()) View.GONE else View.VISIBLE
                filterList(query)
                updateRightPanelVisibility()
            }
            override fun afterTextChanged(s: Editable?) {}
        })
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleIncomingVoiceIntent(intent)
    }

    private fun handleIncomingVoiceIntent(intent: Intent?) {
        val query = extractVoiceQuery(intent)
        if (!query.isNullOrBlank()) {
            cancelPendingCall()
            if (allContacts.isEmpty() && hasPermission(Manifest.permission.READ_CONTACTS)) {
                pendingVoiceQuery = query
                loadContacts {
                    val q = pendingVoiceQuery
                    pendingVoiceQuery = null
                    if (!q.isNullOrBlank()) {
                        handleSpokenName(q)
                    }
                }
            } else {
                handleSpokenName(query)
            }
            return
        }

        // Steering wheel physical voice button (Fiat Panda CAN-Bus) pressed while app is already open
        if (isVoiceCommandIntent(intent)) {
            cancelPendingCall()
            if (allContacts.isEmpty() && hasPermission(Manifest.permission.READ_CONTACTS)) {
                pendingVoiceTrigger = true
                loadContacts {
                    pendingVoiceTrigger = false
                    scheduleAutoVoiceListen(VOICE_AUTO_START_DELAY_MS, withBeep = true)
                }
            } else {
                scheduleAutoVoiceListen(VOICE_AUTO_START_DELAY_MS, withBeep = true)
            }
        }
    }

    private fun isVoiceCommandIntent(intent: Intent?): Boolean {
        if (intent == null) return false
        if (intent.getBooleanExtra(EXTRA_FROM_STEERING_WHEEL, false)) return true
        val action = intent.action ?: return false
        return action == Intent.ACTION_VOICE_COMMAND ||
            action == Intent.ACTION_ASSIST ||
            action == "android.speech.action.WEB_SEARCH" ||
            action == ACTION_MEDIA_PLAY_FROM_SEARCH ||
            action == Intent.ACTION_SEARCH_LONG_PRESS
    }

    private fun extractVoiceQuery(intent: Intent?): String? {
        if (intent == null) return null
        val candidates = listOf(
            intent.getStringExtra(SearchManager.QUERY),
            intent.getStringExtra(Intent.EXTRA_TEXT),
            intent.getStringExtra("query")
        )
        return candidates.firstOrNull { !it.isNullOrBlank() }?.trim()
    }

    private fun playStartListeningBeep() {
        try {
            releaseToneGenerator()
            val tg = ToneGenerator(AudioManager.STREAM_MUSIC, 75)
            activeToneGenerator = tg
            tg.startTone(ToneGenerator.TONE_PROP_BEEP, 120)
            mainHandler.postDelayed({
                if (activeToneGenerator === tg) {
                    releaseToneGenerator()
                }
            }, 220L)
        } catch (_: Exception) {
            // Ignore audio tone failures on restricted vendor audio HALs
        }
    }

    private fun releaseToneGenerator() {
        try {
            activeToneGenerator?.release()
        } catch (_: Exception) {}
        activeToneGenerator = null
    }

    private fun cancelPendingVoiceListen() {
        pendingVoiceRunnable?.let { mainHandler.removeCallbacks(it) }
        pendingVoiceRunnable = null
    }

    private fun scheduleAutoVoiceListen(delayMs: Long, withBeep: Boolean) {
        cancelPendingVoiceListen()
        tvStatus.text = "Activando micrófono del volante..."
        val runnable = Runnable {
            pendingVoiceRunnable = null
            if (isFinishing || isDestroyed) return@Runnable
            if (withBeep) {
                playStartListeningBeep()
            }
            startVoiceRecognition()
        }
        pendingVoiceRunnable = runnable
        mainHandler.postDelayed(runnable, delayMs)
    }

    private fun clearVoiceDisambiguation() {
        isDisambiguatingVoice = false
        selectedContactIndex = -1
        if (::adapter.isInitialized) {
            adapter.selectedPosition = -1
            adapter.notifyDataSetChanged()
        }
    }

    private fun moveContactSelection(delta: Int) {
        if (!isDisambiguatingVoice || visibleContacts.isEmpty()) return
        val size = visibleContacts.size
        val baseIndex = if (selectedContactIndex in 0 until size) selectedContactIndex else 0
        val nextIndex = (baseIndex + delta + size) % size
        selectedContactIndex = nextIndex
        adapter.selectedPosition = nextIndex
        adapter.notifyDataSetChanged()
        lvContacts.smoothScrollToPosition(nextIndex)
        val chosen = visibleContacts[nextIndex]
        tvStatus.text = "Flechas volante y OK (${nextIndex + 1}/$size): ${chosen.name}"
        speakConfirmation(chosen.name)
    }

    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        if (event.action == KeyEvent.ACTION_DOWN && event.repeatCount == 0) {
            when (event.keyCode) {
                KeyEvent.KEYCODE_VOICE_ASSIST,
                KeyEvent.KEYCODE_HEADSETHOOK -> {
                    cancelPendingCall()
                    scheduleAutoVoiceListen(VOICE_AUTO_START_DELAY_MS, withBeep = true)
                    return true
                }
                KeyEvent.KEYCODE_ENDCALL -> {
                    if (pendingCallRunnable != null || pendingVoiceRunnable != null || isListening || isDisambiguatingVoice) {
                        cancelPendingCall()
                        stopVoiceRecognition()
                        tvStatus.text = "Llamada cancelada. Pulsa HABLAR."
                        return true
                    }
                }
                KeyEvent.KEYCODE_MEDIA_NEXT,
                KeyEvent.KEYCODE_DPAD_DOWN -> {
                    if (isDisambiguatingVoice && visibleContacts.isNotEmpty()) {
                        moveContactSelection(1)
                        return true
                    }
                }
                KeyEvent.KEYCODE_MEDIA_PREVIOUS,
                KeyEvent.KEYCODE_DPAD_UP -> {
                    if (isDisambiguatingVoice && visibleContacts.isNotEmpty()) {
                        moveContactSelection(-1)
                        return true
                    }
                }
                KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE,
                KeyEvent.KEYCODE_DPAD_CENTER,
                KeyEvent.KEYCODE_ENTER -> {
                    if (isDisambiguatingVoice && selectedContactIndex in visibleContacts.indices) {
                        confirmAndPlaceCall(visibleContacts[selectedContactIndex], speakConfirmation = true)
                        return true
                    }
                }
            }
        }
        return super.dispatchKeyEvent(event)
    }

    private fun getDisplayMode(): String {
        val prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        return prefs.getString(KEY_DISPLAY_MODE, MODE_CAR) ?: MODE_CAR
    }

    private fun applyDisplayModeOrientation(mode: String) {
        requestedOrientation = if (mode == MODE_PHONE) {
            ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
        } else {
            ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
        }
    }

    private fun applySavedNightMode() {
        val prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val isNight = prefs.getBoolean(KEY_NIGHT_MODE, true)
        AppCompatDelegate.setDefaultNightMode(
            if (isNight) AppCompatDelegate.MODE_NIGHT_YES else AppCompatDelegate.MODE_NIGHT_NO
        )
    }

    private fun toggleDayNightMode() {
        val prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val nextNight = !prefs.getBoolean(KEY_NIGHT_MODE, true)
        prefs.edit().putBoolean(KEY_NIGHT_MODE, nextNight).apply()
        AppCompatDelegate.setDefaultNightMode(
            if (nextNight) AppCompatDelegate.MODE_NIGHT_YES else AppCompatDelegate.MODE_NIGHT_NO
        )
    }

    private fun updateThemeButtonLabel() {
        val prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val isNight = prefs.getBoolean(KEY_NIGHT_MODE, true)
        btnTheme.text = if (isNight) "Día" else "Noche"
    }

    private fun updateVoiceAvailabilityHint() {
        val available = SpeechRecognizer.isRecognitionAvailable(this)
        if (available) {
            tvVoiceHint.visibility = View.GONE
        } else {
            tvVoiceHint.visibility = View.VISIBLE
            tvVoiceHint.text = "Voz no integrada — pulsa HABLAR para probar selector o usa teclado"
        }
    }

    private fun setVoiceButtonListeningState(listening: Boolean) {
        if (!::btnVoice.isInitialized || !::tvVoiceLabel.isInitialized) return
        btnVoice.setBackgroundResource(
            if (listening) R.drawable.bg_voice_button_listening else R.drawable.bg_voice_button
        )
        tvVoiceLabel.text = if (listening) "PARAR" else "HABLAR"
    }

    private fun updateRightPanelVisibility() {
        val hasQuery = etSearch.text?.isNotBlank() == true
        val showContacts = showingContactsMode || hasQuery
        keypadContainer.visibility = if (showContacts) View.GONE else View.VISIBLE
        contactsContainer.visibility = if (showContacts) View.VISIBLE else View.GONE
    }

    private fun setupKeypad() {
        val keyMap = listOf(
            R.id.btnKey1 to "1",
            R.id.btnKey2 to "2",
            R.id.btnKey3 to "3",
            R.id.btnKey4 to "4",
            R.id.btnKey5 to "5",
            R.id.btnKey6 to "6",
            R.id.btnKey7 to "7",
            R.id.btnKey8 to "8",
            R.id.btnKey9 to "9",
            R.id.btnKeyStar to "*",
            R.id.btnKey0 to "0",
            R.id.btnKeyHash to "#"
        )
        for ((id, digit) in keyMap) {
            findViewById<Button>(id).setOnClickListener {
                if (dialedNumber.length < 24) {
                    dialedNumber.append(digit)
                    tvDialDisplay.text = dialedNumber.toString()
                }
            }
        }
        // Long-press 0 inserts '+' for international numbers
        findViewById<Button>(R.id.btnKey0).setOnLongClickListener {
            if (dialedNumber.isEmpty()) {
                dialedNumber.append("+")
                tvDialDisplay.text = dialedNumber.toString()
                true
            } else {
                false
            }
        }

        val btnDelete = findViewById<Button>(R.id.btnDialDelete)
        btnDelete.setOnClickListener {
            if (dialedNumber.isNotEmpty()) {
                dialedNumber.deleteCharAt(dialedNumber.length - 1)
                tvDialDisplay.text = dialedNumber.toString()
            }
        }
        btnDelete.setOnLongClickListener {
            dialedNumber.clear()
            tvDialDisplay.text = ""
            true
        }

        findViewById<Button>(R.id.btnDialCall).setOnClickListener {
            val raw = dialedNumber.toString().trim()
            if (raw.isEmpty()) {
                Toast.makeText(this, "Marca un número en el teclado o pulsa HABLAR", Toast.LENGTH_SHORT).show()
                return@setOnClickListener
            }
            val direct = PhoneContact(raw, raw, raw, raw)
            confirmAndPlaceCall(direct, speakConfirmation = false)
        }
    }

    private fun initTextToSpeech() {
        tts = TextToSpeech(this) { status ->
            if (status == TextToSpeech.SUCCESS) {
                val res = tts?.setLanguage(Locale("es", "ES"))
                isTtsReady = res != TextToSpeech.LANG_MISSING_DATA &&
                    res != TextToSpeech.LANG_NOT_SUPPORTED
                tts?.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                    override fun onStart(utteranceId: String?) {}
                    override fun onDone(utteranceId: String?) {
                        abandonVoiceAudioFocus()
                    }
                    @Deprecated("Deprecated in Java")
                    override fun onError(utteranceId: String?) {
                        abandonVoiceAudioFocus()
                    }
                })
            }
        }
    }

    private fun speakConfirmation(text: String) {
        if (!isTtsReady) return
        requestVoiceAudioFocus(forSpeaking = true)
        val params = Bundle().apply {
            putInt(TextToSpeech.Engine.KEY_PARAM_STREAM, AudioManager.STREAM_MUSIC)
        }
        tts?.speak(text, TextToSpeech.QUEUE_FLUSH, params, "llamada_confirm_${System.currentTimeMillis()}")
    }

    private fun requestVoiceAudioFocus(forSpeaking: Boolean) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val usage = if (forSpeaking) {
                AudioAttributes.USAGE_ASSISTANCE_NAVIGATION_GUIDANCE
            } else {
                AudioAttributes.USAGE_VOICE_COMMUNICATION
            }
            val focusGain = if (forSpeaking) {
                AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK
            } else {
                AudioManager.AUDIOFOCUS_GAIN_TRANSIENT
            }
            val attrs = AudioAttributes.Builder()
                .setUsage(usage)
                .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                .build()
            val req = AudioFocusRequest.Builder(focusGain)
                .setAudioAttributes(attrs)
                .setWillPauseWhenDucked(false)
                .setOnAudioFocusChangeListener { }
                .build()
            audioFocusRequest = req
            audioManager.requestAudioFocus(req)
        } else {
            @Suppress("DEPRECATION")
            audioManager.requestAudioFocus(
                null,
                AudioManager.STREAM_MUSIC,
                AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK
            )
        }
    }

    private fun abandonVoiceAudioFocus() {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                audioFocusRequest?.let { audioManager.abandonAudioFocusRequest(it) }
                audioFocusRequest = null
            } else {
                @Suppress("DEPRECATION")
                audioManager.abandonAudioFocus(null)
            }
        } catch (_: Exception) {
            // Ignore audio focus cleanup errors on vendor HALs
        }
    }

    private fun hasPermission(permission: String): Boolean {
        return ContextCompat.checkSelfPermission(this, permission) == PackageManager.PERMISSION_GRANTED
    }

    private fun ensurePermissionsAndStart() {
        val requested = mutableListOf(
            Manifest.permission.READ_CONTACTS,
            Manifest.permission.RECORD_AUDIO
        )
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            requested.add(Manifest.permission.BLUETOOTH_CONNECT)
        }
        val needed = requested.filter { !hasPermission(it) }

        if (needed.isEmpty()) {
            loadContacts {
                val query = pendingVoiceQuery
                if (!query.isNullOrBlank()) {
                    pendingVoiceQuery = null
                    pendingVoiceTrigger = false
                    hasAutoStarted = true
                    handleSpokenName(query)
                } else if (pendingVoiceTrigger) {
                    pendingVoiceTrigger = false
                    hasAutoStarted = true
                    scheduleAutoVoiceListen(VOICE_AUTO_START_DELAY_MS, withBeep = true)
                } else if (!hasAutoStarted) {
                    hasAutoStarted = true
                    if (SpeechRecognizer.isRecognitionAvailable(this)) {
                        startVoiceRecognition()
                    }
                }
            }
        } else {
            permissionLauncher.launch(needed.toTypedArray())
        }
    }

    private fun loadContacts(onLoaded: () -> Unit) {
        ioExecutor.execute {
            val loaded = mutableListOf<PhoneContact>()
            val seen = HashSet<String>()
            try {
                // Reads contacts from ALL synced accounts (Google, Samsung, Outlook, BT, SIM)
                val cursor = contentResolver.query(
                    ContactsContract.CommonDataKinds.Phone.CONTENT_URI,
                    arrayOf(
                        ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME,
                        ContactsContract.CommonDataKinds.Phone.NUMBER
                    ),
                    null,
                    null,
                    "${ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME} ASC"
                )

                cursor?.use { c ->
                    val nameIdx = c.getColumnIndex(ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME)
                    val numIdx = c.getColumnIndex(ContactsContract.CommonDataKinds.Phone.NUMBER)
                    while (c.moveToNext()) {
                        val name = c.getString(nameIdx)?.trim().orEmpty()
                        val rawNum = c.getString(numIdx)?.trim().orEmpty()
                        val cleanNum = sanitizePhone(rawNum)
                        val key = "$name|$cleanNum"
                        if (name.isNotEmpty() && cleanNum.isNotEmpty() && seen.add(key)) {
                            val norm = normalizeText(name)
                            loaded.add(PhoneContact(name, rawNum, norm, spanishPhoneticKey(norm)))
                        }
                    }
                }
            } catch (e: Exception) {
                appendInternalLog("Error cargando contactos: ${e.message}")
            }

            runOnUiThread {
                allContacts.clear()
                allContacts.addAll(loaded)
                filterList(etSearch.text?.toString().orEmpty())
                tvStatus.text = buildReadyStatusText()
                onLoaded()
            }
        }
    }

    private fun launchSpeechFallbackOrSearch() {
        val speechIntent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
            putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            putExtra(RecognizerIntent.EXTRA_LANGUAGE, "es-ES")
            putExtra(RecognizerIntent.EXTRA_PROMPT, "Di el nombre o número a llamar")
        }
        try {
            requestVoiceAudioFocus(forSpeaking = false)
            speechIntentLauncher.launch(speechIntent)
            return
        } catch (e: Exception) {
            abandonVoiceAudioFocus()
            appendInternalLog("Fallback ACTION_RECOGNIZE_SPEECH no disponible: ${e.message}")
        }

        // Si tampoco hay actividad externa de voz, abrir búsqueda rápida de contactos
        showingContactsMode = true
        updateRightPanelVisibility()
        etSearch.requestFocus()
        Toast.makeText(
            this,
            "Motor de voz no disponible en esta unidad. Usa búsqueda o teclado.",
            Toast.LENGTH_LONG
        ).show()
    }

    private fun startVoiceRecognition() {
        if (!hasPermission(Manifest.permission.RECORD_AUDIO)) {
            permissionLauncher.launch(arrayOf(Manifest.permission.RECORD_AUDIO))
            return
        }
        if (!SpeechRecognizer.isRecognitionAvailable(this)) {
            updateVoiceAvailabilityHint()
            tvStatus.text = "Probando selector de voz del sistema..."
            appendInternalLog("SpeechRecognizer no disponible; intentando ACTION_RECOGNIZE_SPEECH")
            launchSpeechFallbackOrSearch()
            return
        }

        releaseVoiceAndAudioFocus()
        requestVoiceAudioFocus(forSpeaking = false)

        speechRecognizer = SpeechRecognizer.createSpeechRecognizer(this).apply {
            setRecognitionListener(object : RecognitionListener {
                override fun onReadyForSpeech(params: Bundle?) {
                    isListening = true
                    setVoiceButtonListeningState(true)
                    tvStatus.text = "Te escucho: di el nombre o número"
                }
                override fun onBeginningOfSpeech() {}
                override fun onRmsChanged(rmsdB: Float) {}
                override fun onBufferReceived(buffer: ByteArray?) {}
                override fun onEndOfSpeech() {
                    isListening = false
                    setVoiceButtonListeningState(false)
                }
                override fun onError(error: Int) {
                    isListening = false
                    setVoiceButtonListeningState(false)
                    abandonVoiceAudioFocus()
                    tvStatus.text = "Pulsa HABLAR o el botón del volante"
                    if (error != SpeechRecognizer.ERROR_NO_MATCH && error != SpeechRecognizer.ERROR_SPEECH_TIMEOUT) {
                        appendInternalLog("SpeechRecognizer error code: $error")
                    }
                }
                override fun onPartialResults(partialResults: Bundle?) {
                    val partial = partialResults
                        ?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                        ?.firstOrNull()
                    if (!partial.isNullOrBlank()) {
                        tvTranscript.text = "«$partial»"
                    }
                }
                override fun onResults(results: Bundle?) {
                    isListening = false
                    setVoiceButtonListeningState(false)
                    abandonVoiceAudioFocus()
                    val spoken = results
                        ?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                        ?.firstOrNull()
                        .orEmpty()
                    handleSpokenName(spoken)
                }
                override fun onEvent(eventType: Int, params: Bundle?) {}
            })
        }

        val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
            putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            putExtra(RecognizerIntent.EXTRA_LANGUAGE, "es-ES")
            putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
        }
        try {
            speechRecognizer?.startListening(intent)
        } catch (e: Exception) {
            abandonVoiceAudioFocus()
            appendInternalLog("Error iniciando micrófono: ${e.message}")
            launchSpeechFallbackOrSearch()
        }
    }

    private fun stopVoiceRecognition() {
        try {
            speechRecognizer?.stopListening()
        } catch (_: Exception) {}
        isListening = false
        setVoiceButtonListeningState(false)
        abandonVoiceAudioFocus()
    }

    private fun releaseVoiceAndAudioFocus() {
        try {
            speechRecognizer?.cancel()
            speechRecognizer?.destroy()
        } catch (_: Exception) {}
        speechRecognizer = null
        try {
            tts?.stop()
        } catch (_: Exception) {}
        isListening = false
        setVoiceButtonListeningState(false)
        abandonVoiceAudioFocus()
    }

    private fun handleSpokenName(rawSpoken: String) {
        if (rawSpoken.isBlank()) return
        clearVoiceDisambiguation()
        tvTranscript.text = "«$rawSpoken»"

        val query = stripSpanishCommandPrefix(normalizeText(rawSpoken))
        if (query.length < 2) {
            tvStatus.text = "No entendí el nombre. Inténtalo de nuevo."
            return
        }

        // Direct spoken phone number support (e.g., "llamar al 600 123 456")
        val directDigits = extractDirectPhoneDigits(query)
        if (directDigits != null) {
            val directContact = PhoneContact(directDigits, directDigits, directDigits, directDigits)
            confirmAndPlaceCall(directContact, speakConfirmation = true)
            return
        }

        val queryPhon = spanishPhoneticKey(query)
        val ranked = allContacts
            .map { contact ->
                val score = maxOf(
                    matchScore(query, contact.normalizedName),
                    matchScore(queryPhon, contact.phoneticName) * 0.96
                )
                contact to score
            }
            .filter { it.second >= 0.64 }
            .sortedByDescending { it.second }

        if (ranked.isEmpty()) {
            tvStatus.text = "No encontré ningún contacto para «$query»."
            etSearch.setText(query)
            speakConfirmation("No encontré a $query en la agenda")
            return
        }

        val best = ranked.first()
        val isUniqueBest = ranked.size == 1 ||
            (best.second >= 0.84 && best.second - ranked[1].second >= 0.12)

        if (isUniqueBest) {
            confirmAndPlaceCall(best.first, speakConfirmation = true)
        } else {
            visibleContacts.clear()
            visibleContacts.addAll(ranked.take(8).map { it.first })
            isDisambiguatingVoice = true
            selectedContactIndex = 0
            adapter.selectedPosition = 0
            adapter.notifyDataSetChanged()
            lvContacts.setSelection(0)
            showingContactsMode = true
            updateRightPanelVisibility()

            val spokenOptions = visibleContacts.take(4)
                .mapIndexed { index, contact -> "${index + 1}, ${contact.name}" }
                .joinToString(". ")
            tvStatus.text = "Flechas volante y OK (1/${visibleContacts.size}): ${visibleContacts[0].name}"
            speakConfirmation("He encontrado ${visibleContacts.size} contactos: $spokenOptions. Usa las flechas del volante y pulsa OK.")
        }
    }

    private fun confirmAndPlaceCall(contact: PhoneContact, speakConfirmation: Boolean) {
        cancelPendingCall()
        tvStatus.text = "Llamando a ${contact.name}..."
        tvTranscript.text = "${contact.name} · ${contact.number}"

        if (!speakConfirmation) {
            placeCallViaCarBluetoothMcu(contact)
            return
        }

        btnCancelCall.visibility = View.VISIBLE
        speakConfirmation("Llamando a ${contact.name}")

        val runnable = Runnable {
            btnCancelCall.visibility = View.GONE
            pendingCallRunnable = null
            placeCallViaCarBluetoothMcu(contact)
        }
        pendingCallRunnable = runnable
        mainHandler.postDelayed(runnable, AUTO_CALL_CONFIRM_DELAY_MS)
    }

    private fun cancelPendingCall() {
        cancelPendingVoiceListen()
        clearVoiceDisambiguation()
        pendingCallRunnable?.let { mainHandler.removeCallbacks(it) }
        pendingCallRunnable = null
        if (::btnCancelCall.isInitialized) {
            btnCancelCall.visibility = View.GONE
        }
        try {
            tts?.stop()
        } catch (_: Exception) {}
        abandonVoiceAudioFocus()
    }

    private fun getPreferredDialerPkg(): String {
        val prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        return prefs.getString(KEY_PREFERRED_DIALER_PKG, DIALER_AUTO) ?: DIALER_AUTO
    }

    private fun setPreferredDialerPkg(pkg: String) {
        getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .putString(KEY_PREFERRED_DIALER_PKG, pkg)
            .apply()
        syncCallModeSelectionUi()
        tvStatus.text = buildReadyStatusText()
    }

    private fun getAppDisplayLabel(pkg: String): String {
        return try {
            val info = packageManager.getApplicationInfo(pkg, 0)
            packageManager.getApplicationLabel(info).toString().ifBlank { pkg }
        } catch (_: Exception) {
            when (pkg) {
                "com.truecaller" -> "Truecaller"
                "com.google.android.dialer" -> "Teléfono Google"
                "com.callapp.contacts" -> "CallApp"
                "com.xyauto.bt" -> "BT XYAuto"
                "com.syu.bt" -> "BT FYT/SYU"
                "com.tw.bt" -> "BT Topway"
                "com.qf.bt" -> "BT QF"
                else -> pkg
            }
        }
    }

    private fun updateCallModePillsUi() {
        val activeGreen = R.drawable.bg_mode_pill_active
        val activeOrange = R.drawable.bg_mode_pill_active_orange
        val inactive = R.drawable.bg_mode_pill_inactive
        val inactiveText = ContextCompat.getColor(this, R.color.pill_inactive_text)
        val activeText = ContextCompat.getColor(this, R.color.white)

        btnModeDirect.setBackgroundResource(if (selectedCallMode == CALL_MODE_DIRECT) activeGreen else inactive)
        btnModeDirect.setTextColor(if (selectedCallMode == CALL_MODE_DIRECT) activeText else inactiveText)

        btnModeChooser.setBackgroundResource(if (selectedCallMode == CALL_MODE_CHOOSER) activeOrange else inactive)
        btnModeChooser.setTextColor(if (selectedCallMode == CALL_MODE_CHOOSER) activeText else inactiveText)

        btnModeWhatsApp.setBackgroundResource(if (selectedCallMode == CALL_MODE_WHATSAPP) activeGreen else inactive)
        btnModeWhatsApp.setTextColor(if (selectedCallMode == CALL_MODE_WHATSAPP) activeText else inactiveText)
    }

    private fun syncCallModeSelectionUi() {
        val pkg = getPreferredDialerPkg()
        when (pkg) {
            DIALER_CHOOSER -> {
                btnPickCallApp.text = "Elegir"
                selectedCallMode = CALL_MODE_CHOOSER
            }
            DIALER_AUTO -> {
                btnPickCallApp.text = "App BT"
                if (selectedCallMode != CALL_MODE_WHATSAPP) {
                    selectedCallMode = CALL_MODE_DIRECT
                }
            }
            else -> {
                val shortLabel = getAppDisplayLabel(pkg).take(10)
                btnPickCallApp.text = shortLabel
                selectedCallMode = CALL_MODE_DIRECT
            }
        }
        updateCallModePillsUi()
    }

    private fun isBluetoothHfpConnected(): Boolean? {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S &&
            !hasPermission(Manifest.permission.BLUETOOTH_CONNECT)
        ) {
            return null
        }
        return try {
            val manager = getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager
            val adapter = manager?.adapter ?: return null
            if (!adapter.isEnabled) return false
            val state = adapter.getProfileConnectionState(BluetoothProfile.HEADSET)
            state == BluetoothProfile.STATE_CONNECTED
        } catch (_: SecurityException) {
            null
        } catch (_: Exception) {
            null
        }
    }

    private fun buildReadyStatusText(): String {
        val targetLabel = when (val pkg = getPreferredDialerPkg()) {
            DIALER_AUTO -> "BT Auto"
            DIALER_CHOOSER -> "Elegir app"
            else -> getAppDisplayLabel(pkg)
        }
        val btTag = when (isBluetoothHfpConnected()) {
            true -> "BT conectado"
            false -> "Sin BT"
            null -> targetLabel
        }
        return "${allContacts.size} contactos · $targetLabel ($btTag)"
    }

    private fun queryTelHandlers(action: String, sampleNumber: String = "123456"): List<String> {
        val intent = Intent(action, Uri.parse("tel:$sampleNumber"))
        return try {
            val resolved = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                packageManager.queryIntentActivities(
                    intent,
                    PackageManager.ResolveInfoFlags.of(0L)
                )
            } else {
                @Suppress("DEPRECATION")
                packageManager.queryIntentActivities(intent, 0)
            }
            resolved.mapNotNull { it.activityInfo?.packageName }
        } catch (_: Exception) {
            emptyList()
        }
    }

    private fun isPackageInstalled(pkg: String): Boolean {
        return try {
            packageManager.getApplicationInfo(pkg, 0)
            true
        } catch (_: Exception) {
            false
        }
    }

    private fun discoverDialerApps(): List<DialerAppOption> {
        val pkgs = linkedSetOf<String>()
        pkgs.addAll(queryTelHandlers(Intent.ACTION_DIAL))
        pkgs.addAll(queryTelHandlers(Intent.ACTION_VIEW))
        pkgs.addAll(queryTelHandlers(Intent.ACTION_CALL))
        for (known in MCU_BT_PACKAGES + POPULAR_DIALER_PACKAGES) {
            if (isPackageInstalled(known)) {
                pkgs.add(known)
            }
        }
        pkgs.remove(packageName)

        val priority = MCU_BT_PACKAGES + POPULAR_DIALER_PACKAGES
        return pkgs
            .map { DialerAppOption(it, getAppDisplayLabel(it)) }
            .sortedWith(
                compareBy<DialerAppOption>(
                    { opt ->
                        val idx = priority.indexOf(opt.packageName)
                        if (idx == -1) Int.MAX_VALUE else idx
                    },
                    { it.label.lowercase(Locale.ROOT) }
                )
            )
    }

    private fun showDialerPickerDialog() {
        val discovered = discoverDialerApps()
        val current = getPreferredDialerPkg()
        val btStatus = when (isBluetoothHfpConnected()) {
            true -> "Bluetooth manos libres (HFP): CONECTADO"
            false -> "Bluetooth manos libres (HFP): Desconectado"
            null -> "Bluetooth manos libres (HFP): Permiso o estado no disponible"
        }

        val labels = mutableListOf(
            "Automático (BT Coche + Teléfono / Truecaller / CallApp)",
            "Preguntar siempre (Elegir app)"
        )
        val values = mutableListOf(DIALER_AUTO, DIALER_CHOOSER)

        for (app in discovered) {
            labels.add("${app.label}\n${app.packageName}")
            values.add(app.packageName)
        }

        val checkedIdx = values.indexOf(current).takeIf { it >= 0 } ?: 0

        AlertDialog.Builder(this)
            .setTitle("App de llamada / Bluetooth\n$btStatus")
            .setSingleChoiceItems(labels.toTypedArray(), checkedIdx) { dialog, which ->
                val selected = values[which]
                setPreferredDialerPkg(selected)
                appendInternalLog("App de llamada seleccionada: $selected (instaladas: ${discovered.joinToString { it.packageName }})")
                Toast.makeText(
                    this,
                    "App seleccionada: ${if (selected == DIALER_AUTO) "Automático" else if (selected == DIALER_CHOOSER) "Preguntar siempre" else getAppDisplayLabel(selected)}",
                    Toast.LENGTH_SHORT
                ).show()
                dialog.dismiss()
            }
            .setNegativeButton("Cerrar", null)
            .show()
    }

    private fun tryLaunchPackageCall(pkg: String, number: String): Boolean {
        val telUri = Uri.parse("tel:$number")
        val actions = listOf(Intent.ACTION_DIAL, Intent.ACTION_VIEW)

        for (action in actions) {
            val intent = Intent(action, telUri).apply {
                setPackage(pkg)
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            try {
                if (intent.resolveActivity(packageManager) != null) {
                    startActivity(intent)
                    return true
                }
            } catch (e: Exception) {
                appendInternalLog("Fallo al abrir $pkg ($action): ${e.message}")
            }
        }

        // Vendor head-unit BT MCU apps often omit tel: intent filters; try launcher + common extras
        try {
            val launchIntent = packageManager.getLaunchIntentForPackage(pkg)
            if (launchIntent != null) {
                launchIntent.data = telUri
                launchIntent.putExtra("phone", number)
                launchIntent.putExtra("number", number)
                launchIntent.putExtra("tel", number)
                launchIntent.putExtra("call_number", number)
                launchIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                startActivity(launchIntent)
                return true
            }
        } catch (e: Exception) {
            appendInternalLog("Fallo lanzando paquete BT $pkg: ${e.message}")
        }
        return false
    }

    /**
     * Dialing optimized for Unisoc SC9863A XYAuto / Topway / FYT car head units without SIM card.
     * Supports explicit selection of Truecaller, Google Teléfono, CallApp, or native BT MCU apps.
     * Never invokes ACTION_CALL without checking SIM readiness to avoid "Red móvil no disponible".
     */
    private fun placeCallViaCarBluetoothMcu(contact: PhoneContact) {
        val number = sanitizePhone(contact.number)
        if (number.isEmpty()) return

        // Always release speech/TTS audio focus before handing audio to Bluetooth HFP
        abandonVoiceAudioFocus()

        if (selectedCallMode == CALL_MODE_WHATSAPP) {
            val digitsOnly = number.replace(Regex("[^\\d]"), "")
            try {
                startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("https://wa.me/$digitsOnly")))
                tvStatus.text = "Abriendo WhatsApp para ${contact.name}..."
            } catch (e: Exception) {
                appendInternalLog("Error abriendo WhatsApp: ${e.message}")
                Toast.makeText(this, "WhatsApp no está instalado", Toast.LENGTH_SHORT).show()
            }
            return
        }

        val preferredPkg = getPreferredDialerPkg()
        if (selectedCallMode == CALL_MODE_CHOOSER || preferredPkg == DIALER_CHOOSER) {
            val dialIntent = Intent(Intent.ACTION_DIAL, Uri.parse("tel:$number")).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            try {
                startActivity(Intent.createChooser(dialIntent, "Llamar a ${contact.name} con..."))
                tvStatus.text = "Elige app para llamar a ${contact.name}"
            } catch (e: Exception) {
                appendInternalLog("Error abriendo selector de apps: ${e.message}")
            }
            return
        }

        // User picked a specific calling / Bluetooth app (Truecaller, Google Teléfono, CallApp, BT MCU...)
        if (preferredPkg != DIALER_AUTO) {
            if (tryLaunchPackageCall(preferredPkg, number)) {
                tvStatus.text = "Marcando con ${getAppDisplayLabel(preferredPkg)}..."
                return
            }
            appendInternalLog("No se pudo abrir app preferida $preferredPkg; usando respaldo automático.")
        }

        val simState = try {
            val tm = getSystemService(Context.TELEPHONY_SERVICE) as? TelephonyManager
            tm?.simState ?: TelephonyManager.SIM_STATE_UNKNOWN
        } catch (_: Exception) {
            TelephonyManager.SIM_STATE_UNKNOWN
        }

        // Auto order: 1) Car head-unit BT MCU dialers, 2) Popular phone/BT apps (Google, Truecaller, CallApp...)
        val candidates = MCU_BT_PACKAGES + POPULAR_DIALER_PACKAGES
        for (pkg in candidates) {
            if (isPackageInstalled(pkg) && tryLaunchPackageCall(pkg, number)) {
                tvStatus.text = "Marcando vía ${getAppDisplayLabel(pkg)}..."
                return
            }
        }

        // Safe universal fallback: ACTION_DIAL works cleanly with car BT without "Red móvil no disponible"
        val fallbackDial = Intent(Intent.ACTION_DIAL, Uri.parse("tel:$number")).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        try {
            startActivity(fallbackDial)
            tvStatus.text = if (simState == TelephonyManager.SIM_STATE_READY) {
                "Marcando ${contact.name}..."
            } else {
                "Abriendo marcador Bluetooth..."
            }
        } catch (e: Exception) {
            val installed = discoverDialerApps().joinToString { it.packageName }
            appendInternalLog("Error en ACTION_DIAL respaldo: ${e.message} | Instaladas: $installed")
            Toast.makeText(this, "No se encontró una app de llamadas Bluetooth. Pulsa 'App BT' para elegir una.", Toast.LENGTH_LONG).show()
        }
    }

    private fun extractDirectPhoneDigits(query: String): String? {
        if (!Regex("^[\\d\\s+]+$").matches(query)) return null
        val digits = query.replace(Regex("[^\\d]"), "")
        if (digits.length < 3) return null
        return if (query.trim().startsWith("+")) "+$digits" else digits
    }

    private fun filterList(query: String) {
        val norm = normalizeText(query)
        visibleContacts.clear()
        if (norm.isEmpty()) {
            visibleContacts.addAll(allContacts)
        } else {
            visibleContacts.addAll(
                allContacts.filter { it.normalizedName.contains(norm) || it.number.contains(norm) }
            )
        }
        adapter.notifyDataSetChanged()
    }

    private fun normalizeText(input: String): String {
        val nfd = Normalizer.normalize(input.lowercase(Locale.ROOT), Normalizer.Form.NFD)
        return nfd
            .replace(Regex("\\p{InCombiningDiacriticalMarks}+"), "")
            .replace(Regex("[^\\p{L}\\p{N}\\s+]"), " ")
            .replace(Regex("\\s+"), " ")
            .trim()
    }

    private fun spanishPhoneticKey(text: String): String {
        return text
            .replace("h", "")
            .replace("v", "b")
            .replace("z", "s")
            .replace(Regex("c(?=[ei])"), "s")
            .replace("qu", "k")
            .replace("c", "k")
            .replace("ll", "y")
            .replace(Regex("g(?=[ei])"), "j")
            .replace("ñ", "n")
    }

    private fun stripSpanishCommandPrefix(text: String): String {
        val prefixes = listOf(
            "por favor llama a ", "por favor llamar a ",
            "llama al numero ", "llamar al numero ",
            "llama a ", "llamar a ",
            "marca a ", "marcar a ", "llama al ", "llamar al ",
            "marca al ", "marcar al ", "marca ", "marcar ",
            "busca a ", "buscar a ", "busca ", "buscar ",
            "telefono de ", "llama ", "llamar "
        )
        for (p in prefixes) {
            if (text.startsWith(p)) return text.removePrefix(p).trim()
        }
        return text
    }

    private fun matchScore(query: String, target: String): Double {
        if (query.isEmpty() || target.isEmpty()) return 0.0
        if (query == target) return 1.0
        if (target.startsWith(query)) return 0.92
        val qTokens = query.split(" ").filter { it.length >= 2 }
        val tTokens = target.split(" ").filter { it.isNotEmpty() }
        if (qTokens.isNotEmpty() && tTokens.isNotEmpty()) {
            val matched = qTokens.count { qt ->
                tTokens.any { nt -> nt == qt || nt.startsWith(qt) || levenshteinSimilarity(qt, nt) >= 0.76 }
            }
            if (matched == qTokens.size) return 0.89
        }
        return levenshteinSimilarity(query, target)
    }

    private fun levenshteinSimilarity(a: String, b: String): Double {
        if (a == b) return 1.0
        val maxLen = maxOf(a.length, b.length)
        if (maxLen == 0) return 1.0
        val dp = IntArray(b.length + 1) { it }
        for (i in 1..a.length) {
            var prev = dp[0]
            dp[0] = i
            for (j in 1..b.length) {
                val temp = dp[j]
                val cost = if (a[i - 1] == b[j - 1]) 0 else 1
                dp[j] = minOf(dp[j] + 1, dp[j - 1] + 1, prev + cost)
                prev = temp
            }
        }
        return 1.0 - dp[b.length].toDouble() / maxLen
    }

    private fun sanitizePhone(raw: String): String {
        val trimmed = raw.trim()
        val hasPlus = trimmed.startsWith("+")
        val digits = trimmed.replace(Regex("[^\\d]"), "")
        return if (hasPlus) "+$digits" else digits
    }

    private fun appendInternalLog(entry: String) {
        val prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        if (!prefs.getBoolean(KEY_COLLECT_ERRORS, true)) return
        val existing = prefs.getString(KEY_LAST_ERROR, "").orEmpty()
        val combined = "$entry\n---\n$existing".take(3000)
        prefs.edit().putString(KEY_LAST_ERROR, combined).apply()
    }

    private fun getAppVersionName(): String {
        return try {
            packageManager.getPackageInfo(packageName, 0).versionName ?: "2.0.0"
        } catch (_: Exception) {
            "2.0.0"
        }
    }

    private fun getDeviceModel(): String {
        val manufacturer = Build.MANUFACTURER.replaceFirstChar { it.uppercase() }
        return "$manufacturer ${Build.MODEL} (Android ${Build.VERSION.RELEASE}, ${Build.HARDWARE})"
    }

    private fun installCrashCollector() {
        val defaultHandler = Thread.getDefaultUncaughtExceptionHandler()
        Thread.setDefaultUncaughtExceptionHandler { thread, throwable ->
            val prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            if (prefs.getBoolean(KEY_COLLECT_ERRORS, true)) {
                val sw = StringWriter()
                throwable.printStackTrace(PrintWriter(sw))
                val report = "Crash: ${sw.toString().take(2500)}"
                val existing = prefs.getString(KEY_LAST_ERROR, "").orEmpty()
                prefs.edit().putString(KEY_LAST_ERROR, "$report\n---\n$existing".take(3000)).commit()
            }
            defaultHandler?.uncaughtException(thread, throwable)
        }
    }

    private fun formatTagForDisplay(tag: String): String {
        val trimmed = tag.trim()
        return if (trimmed.startsWith("v", ignoreCase = true)) trimmed else "v$trimmed"
    }

    private fun syncOtaBubbleUi() {
        if (!::otaBubbleContainer.isInitialized) return
        val tag = availableReleaseTag
        val shouldShow = !tag.isNullOrBlank() &&
            (otaDownloading || pendingInstallApk != null || otaDismissedForTag != tag)

        if (!shouldShow) {
            otaBubbleContainer.visibility = View.GONE
            return
        }

        otaBubbleContainer.visibility = View.VISIBLE
        tvOtaMessage.text = otaMessageText.ifBlank {
            "Nueva actualización disponible (${formatTagForDisplay(tag!!)}) — Pulsa para descargar e instalar"
        }

        if (otaDownloading || otaProgressPercent > 0) {
            otaProgressRow.visibility = View.VISIBLE
            pbOtaProgress.isIndeterminate = otaProgressIndeterminate
            if (!otaProgressIndeterminate) {
                pbOtaProgress.progress = otaProgressPercent.coerceIn(0, 100)
            }
            tvOtaPercent.text = otaProgressLabel
        } else {
            otaProgressRow.visibility = View.GONE
        }
        btnOtaClose.visibility = if (otaDownloading) View.INVISIBLE else View.VISIBLE
    }

    private fun onOtaBubbleClicked() {
        if (otaDownloading) return

        val readyApk = pendingInstallApk
        if (readyApk != null && readyApk.exists()) {
            installDownloadedApk(readyApk)
            return
        }

        val apkUrl = availableApkUrl
        val tag = availableReleaseTag.orEmpty()
        if (!apkUrl.isNullOrBlank() && apkUrl.startsWith("https://")) {
            startApkDownloadAndInstall(apkUrl, tag)
            return
        }

        val htmlUrl = availableHtmlUrl
        if (!htmlUrl.isNullOrBlank() && htmlUrl.startsWith("https://")) {
            try {
                startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(htmlUrl)))
            } catch (e: Exception) {
                appendInternalLog("No se pudo abrir página de release: ${e.message}")
            }
        } else {
            Toast.makeText(this, "No se encontró archivo .apk en la release.", Toast.LENGTH_SHORT).show()
        }
    }

    private fun openHttpsFollowingRedirects(initialUrl: String): HttpURLConnection {
        var currentUrl = initialUrl
        var redirects = 0
        while (redirects <= 5) {
            require(currentUrl.startsWith("https://")) { "Solo se permiten descargas HTTPS" }
            val conn = (URL(currentUrl).openConnection() as HttpURLConnection).apply {
                requestMethod = "GET"
                instanceFollowRedirects = false
                connectTimeout = 15000
                readTimeout = 30000
                setRequestProperty("User-Agent", "Llamada-por-voz-OTA")
                setRequestProperty("Accept", "application/octet-stream, */*")
            }
            val code = conn.responseCode
            if (code in listOf(301, 302, 303, 307, 308)) {
                val location = conn.getHeaderField("Location")
                conn.disconnect()
                if (location.isNullOrBlank()) {
                    throw IllegalStateException("Redirección sin destino (HTTP $code)")
                }
                val resolved = URL(URL(currentUrl), location).toString()
                require(resolved.startsWith("https://")) { "Redirección insegura bloqueada" }
                currentUrl = resolved
                redirects++
            } else {
                return conn
            }
        }
        throw IllegalStateException("Demasiadas redirecciones al descargar APK")
    }

    private fun startApkDownloadAndInstall(apkUrl: String, tag: String) {
        val displayTag = formatTagForDisplay(tag)
        otaDownloading = true
        otaProgressPercent = 0
        otaProgressIndeterminate = true
        otaProgressLabel = "..."
        otaMessageText = "Descargando actualización ($displayTag)..."
        syncOtaBubbleUi()

        ioExecutor.execute {
            val baseDir = getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS) ?: cacheDir
            if (!baseDir.exists()) {
                baseDir.mkdirs()
            }
            val partFile = File(baseDir, "llamada-por-voz-update.apk.part")
            val apkFile = File(baseDir, "llamada-por-voz-update.apk")
            var conn: HttpURLConnection? = null
            try {
                if (partFile.exists()) partFile.delete()
                conn = openHttpsFollowingRedirects(apkUrl)
                val code = conn.responseCode
                if (code !in 200..299) {
                    throw IllegalStateException("HTTP $code")
                }

                val totalBytes = conn.contentLengthLong
                var downloaded = 0L
                var lastUiUpdateMs = 0L
                var lastPercent = -1

                conn.inputStream.use { input ->
                    FileOutputStream(partFile).use { output ->
                        val buffer = ByteArray(16 * 1024)
                        while (true) {
                            val read = input.read(buffer)
                            if (read <= 0) break
                            output.write(buffer, 0, read)
                            downloaded += read

                            val now = System.currentTimeMillis()
                            if (totalBytes > 0L) {
                                val pct = ((downloaded * 100L) / totalBytes).toInt().coerceIn(0, 100)
                                if (pct != lastPercent && (pct - lastPercent >= 2 || now - lastUiUpdateMs >= 180L || pct == 100)) {
                                    lastPercent = pct
                                    lastUiUpdateMs = now
                                    runOnUiThread {
                                        if (!isFinishing && !isDestroyed) {
                                            otaProgressIndeterminate = false
                                            otaProgressPercent = pct
                                            otaProgressLabel = "$pct%"
                                            syncOtaBubbleUi()
                                        }
                                    }
                                }
                            } else if (now - lastUiUpdateMs >= 250L) {
                                lastUiUpdateMs = now
                                val kb = downloaded / 1024L
                                runOnUiThread {
                                    if (!isFinishing && !isDestroyed) {
                                        otaProgressIndeterminate = true
                                        otaProgressLabel = if (kb >= 1024) {
                                            String.format(Locale.US, "%.1fMB", kb / 1024.0)
                                        } else {
                                            "${kb}KB"
                                        }
                                        syncOtaBubbleUi()
                                    }
                                }
                            }
                        }
                        output.flush()
                    }
                }

                if (apkFile.exists()) apkFile.delete()
                if (!partFile.renameTo(apkFile)) {
                    partFile.copyTo(apkFile, overwrite = true)
                    partFile.delete()
                }

                runOnUiThread {
                    if (isFinishing || isDestroyed) return@runOnUiThread
                    otaDownloading = false
                    otaProgressIndeterminate = false
                    otaProgressPercent = 100
                    otaProgressLabel = "100%"
                    otaMessageText = "Descarga completa ($displayTag) — Abriendo instalador..."
                    pendingInstallApk = apkFile
                    syncOtaBubbleUi()
                    installDownloadedApk(apkFile)
                }
            } catch (e: Exception) {
                if (partFile.exists()) partFile.delete()
                appendInternalLog("Error descargando APK OTA: ${e.message}")
                runOnUiThread {
                    if (isFinishing || isDestroyed) return@runOnUiThread
                    otaDownloading = false
                    otaProgressPercent = 0
                    otaProgressIndeterminate = false
                    otaProgressLabel = "0%"
                    otaMessageText = "Error al descargar ($displayTag) — Pulsa para reintentar"
                    syncOtaBubbleUi()
                    Toast.makeText(
                        this,
                        "No se pudo descargar la actualización. Pulsa la burbuja para reintentar.",
                        Toast.LENGTH_LONG
                    ).show()
                }
            } finally {
                conn?.disconnect()
            }
        }
    }

    private fun installDownloadedApk(apkFile: File) {
        if (!apkFile.exists() || apkFile.length() == 0L) {
            pendingInstallApk = null
            Toast.makeText(this, "El archivo APK no es válido.", Toast.LENGTH_SHORT).show()
            return
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !packageManager.canRequestPackageInstalls()) {
            pendingInstallApk = apkFile
            otaMessageText = "Autoriza instalar apps desconocidas — Pulsa para continuar"
            syncOtaBubbleUi()
            try {
                val permIntent = Intent(
                    Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:$packageName")
                )
                unknownSourcesLauncher.launch(permIntent)
            } catch (e: Exception) {
                appendInternalLog("Error abriendo ajuste de orígenes desconocidos: ${e.message}")
                Toast.makeText(
                    this,
                    "Activa 'Instalar apps desconocidas' en Ajustes del sistema para instalar.",
                    Toast.LENGTH_LONG
                ).show()
            }
            return
        }

        launchApkInstaller(apkFile)
    }

    private fun launchApkInstaller(apkFile: File) {
        try {
            val apkUri = FileProvider.getUriForFile(
                this,
                "$packageName.fileprovider",
                apkFile
            )
            val installIntent = Intent(Intent.ACTION_VIEW).apply {
                setDataAndType(apkUri, "application/vnd.android.package-archive")
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            startActivity(installIntent)
            otaMessageText = "Instalador abierto — Pulsa para reabrir si lo cerraste"
            syncOtaBubbleUi()
        } catch (e: Exception) {
            appendInternalLog("Error lanzando instalador FileProvider: ${e.message}")
            Toast.makeText(
                this,
                "No se pudo abrir el instalador de APK en este dispositivo.",
                Toast.LENGTH_LONG
            ).show()
        }
    }

    private fun checkGithubReleasesUpdate(silentIfUpToDate: Boolean = false) {
        lastAutoUpdateCheckMs = System.currentTimeMillis()
        if (!silentIfUpToDate) {
            Toast.makeText(this, "Buscando actualizaciones...", Toast.LENGTH_SHORT).show()
        }
        ioExecutor.execute {
            var conn: HttpURLConnection? = null
            try {
                val url = URL("https://api.github.com/repos/$GITHUB_REPO/releases/latest")
                conn = (url.openConnection() as HttpURLConnection).apply {
                    requestMethod = "GET"
                    connectTimeout = 8000
                    readTimeout = 8000
                    setRequestProperty("Accept", "application/vnd.github+json")
                    setRequestProperty("User-Agent", "Llamada-por-voz-SC9863A")
                }

                val code = conn.responseCode
                if (code == 404) {
                    if (!silentIfUpToDate) {
                        runOnUiThread {
                            Toast.makeText(this, "No hay nuevas versiones en Releases todavía.", Toast.LENGTH_LONG).show()
                        }
                    }
                    return@execute
                }
                if (code !in 200..299) {
                    if (!silentIfUpToDate) {
                        runOnUiThread {
                            Toast.makeText(this, "No se pudo consultar GitHub Releases (HTTP $code).", Toast.LENGTH_SHORT).show()
                        }
                    }
                    return@execute
                }

                val body = BufferedReader(InputStreamReader(conn.inputStream)).use { it.readText() }
                val json = JSONObject(body)
                val tag = json.optString("tag_name", "").trim()
                val htmlUrl = json.optString("html_url", "").trim()
                val assets = json.optJSONArray("assets")
                var apkUrl = ""
                if (assets != null) {
                    for (i in 0 until assets.length()) {
                        val asset = assets.optJSONObject(i) ?: continue
                        val name = asset.optString("name", "")
                        val downloadUrl = asset.optString("browser_download_url", "")
                        if (name.endsWith(".apk", ignoreCase = true) && downloadUrl.startsWith("https://")) {
                            apkUrl = downloadUrl
                            break
                        }
                    }
                }

                val current = getAppVersionName()
                val hasNewer = tag.isNotEmpty() && isNewerTag(tag, current)

                runOnUiThread {
                    if (isFinishing || isDestroyed) return@runOnUiThread
                    if (hasNewer) {
                        availableReleaseTag = tag
                        availableApkUrl = apkUrl.ifBlank { null }
                        availableHtmlUrl = htmlUrl.ifBlank { null }
                        if (!silentIfUpToDate) {
                            otaDismissedForTag = null
                        }
                        if (!otaDownloading && pendingInstallApk == null) {
                            val displayTag = formatTagForDisplay(tag)
                            otaMessageText = "Nueva actualización disponible ($displayTag) — Pulsa para descargar e instalar"
                        }
                        syncOtaBubbleUi()
                        if (!silentIfUpToDate) {
                            Toast.makeText(
                                this,
                                "Nueva versión encontrada: ${formatTagForDisplay(tag)}. Pulsa la burbuja inferior.",
                                Toast.LENGTH_LONG
                            ).show()
                        }
                    } else if (!silentIfUpToDate) {
                        Toast.makeText(
                            this,
                            "Ya tienes la última versión (v$current).",
                            Toast.LENGTH_SHORT
                        ).show()
                    }
                }
            } catch (e: Exception) {
                appendInternalLog("Error comprobando Releases: ${e.message}")
                if (!silentIfUpToDate) {
                    runOnUiThread {
                        Toast.makeText(this, "Sin conexión para comprobar actualizaciones.", Toast.LENGTH_SHORT).show()
                    }
                }
            } finally {
                conn?.disconnect()
            }
        }
    }

    private fun isNewerTag(remoteTag: String, currentVersion: String): Boolean {
        val remoteParts = remoteTag.removePrefix("v").removePrefix("V").split(".").map {
            it.replace(Regex("[^\\d]"), "").toIntOrNull() ?: 0
        }
        val currentParts = currentVersion.removePrefix("v").removePrefix("V").split(".").map {
            it.replace(Regex("[^\\d]"), "").toIntOrNull() ?: 0
        }
        val maxLen = maxOf(remoteParts.size, currentParts.size)
        for (i in 0 until maxLen) {
            val r = remoteParts.getOrElse(i) { 0 }
            val c = currentParts.getOrElse(i) { 0 }
            if (r > c) return true
            if (r < c) return false
        }
        return false
    }

    private fun showSettingsDialog() {
        val prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val view = LayoutInflater.from(this).inflate(R.layout.dialog_settings, null)

        val tvVersion = view.findViewById<TextView>(R.id.tvSettingsVersion)
        val swAutoUpdates = view.findViewById<SwitchCompat>(R.id.swAutoUpdates)
        val btnCheckNow = view.findViewById<Button>(R.id.btnCheckUpdatesNow)
        val rgDisplayMode = view.findViewById<RadioGroup>(R.id.rgDisplayMode)
        val btnSetVoiceAssistant = view.findViewById<Button>(R.id.btnSetVoiceAssistant)
        val swCollectErrors = view.findViewById<SwitchCompat>(R.id.swCollectErrors)
        val btnReportIssue = view.findViewById<Button>(R.id.btnReportIssue)

        tvVersion.text = "Versión instalada: v${getAppVersionName()}"
        swAutoUpdates.isChecked = prefs.getBoolean(KEY_AUTO_UPDATES, true)
        swCollectErrors.isChecked = prefs.getBoolean(KEY_COLLECT_ERRORS, true)

        val currentMode = getDisplayMode()
        rgDisplayMode.check(if (currentMode == MODE_PHONE) R.id.rbModePhone else R.id.rbModeCar)

        val dialog = AlertDialog.Builder(this)
            .setTitle("Ajustes")
            .setView(view)
            .setNegativeButton("Cerrar", null)
            .create()

        swAutoUpdates.setOnCheckedChangeListener { _, isChecked ->
            prefs.edit().putBoolean(KEY_AUTO_UPDATES, isChecked).apply()
        }

        swCollectErrors.setOnCheckedChangeListener { _, isChecked ->
            prefs.edit().putBoolean(KEY_COLLECT_ERRORS, isChecked).apply()
        }

        btnCheckNow.setOnClickListener {
            dialog.dismiss()
            checkGithubReleasesUpdate(silentIfUpToDate = false)
        }

        btnSetVoiceAssistant.setOnClickListener {
            dialog.dismiss()
            openVoiceAssistantSettings()
        }

        rgDisplayMode.setOnCheckedChangeListener { _, checkedId ->
            val newMode = if (checkedId == R.id.rbModePhone) MODE_PHONE else MODE_CAR
            if (newMode != getDisplayMode()) {
                prefs.edit().putString(KEY_DISPLAY_MODE, newMode).apply()
                applyDisplayModeOrientation(newMode)
                dialog.dismiss()
                Toast.makeText(
                    this,
                    if (newMode == MODE_PHONE) {
                        "Modo Terminal Android (Móvil) activado"
                    } else {
                        "Modo Coche (horizontal 1280×720) activado"
                    },
                    Toast.LENGTH_SHORT
                ).show()
            }
        }

        btnReportIssue.setOnClickListener {
            dialog.dismiss()
            showFeedbackDialog()
        }

        dialog.setOnDismissListener {
            if (activeSettingsDialog === dialog) {
                activeSettingsDialog = null
            }
        }
        activeSettingsDialog = dialog
        dialog.show()
    }

    private fun openVoiceAssistantSettings() {
        val candidates = listOf(
            Intent(Settings.ACTION_VOICE_INPUT_SETTINGS),
            Intent(Settings.ACTION_MANAGE_DEFAULT_APPS_SETTINGS),
            Intent(Settings.ACTION_SETTINGS)
        )
        for (intent in candidates) {
            try {
                startActivity(intent)
                Toast.makeText(
                    this,
                    "Selecciona 'Llamada por voz' como app de asistencia / entrada de voz.",
                    Toast.LENGTH_LONG
                ).show()
                return
            } catch (_: Exception) {
                // Try next settings screen on vendor SC9863A ROMs
            }
        }
        Toast.makeText(
            this,
            "Abre Ajustes > Aplicaciones predeterminadas > Asistencia digital.",
            Toast.LENGTH_LONG
        ).show()
    }

    private fun showFeedbackDialog() {
        val input = EditText(this).apply {
            hint = "Escribe brevemente qué ha pasado..."
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_MULTI_LINE
            minLines = 3
            setPadding(40, 30, 40, 30)
        }

        AlertDialog.Builder(this)
            .setTitle("Reportar fallo o mejora")
            .setMessage("Se recopilará versión, modelo SC9863A/dispositivo y últimos logs internos.")
            .setView(input)
            .setPositiveButton("Enviar") { _, _ ->
                val description = input.text?.toString()?.trim().orEmpty()
                    .ifEmpty { "Sin descripción adicional" }
                showFeedbackOptionsDialog(description)
            }
            .setNegativeButton("Cancelar", null)
            .show()
    }

    private fun showFeedbackOptionsDialog(description: String) {
        val prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val version = getAppVersionName()
        val device = getDeviceModel()
        val logs = prefs.getString(KEY_LAST_ERROR, null)
            ?.takeIf { it.isNotBlank() }
            ?: "No se han registrado errores internos recientes."

        val title = "[Llamada por voz v$version] ${description.take(64)}"
        val body = buildString {
            appendLine("## Reporte de fallo o mejora — Llamada por voz")
            appendLine("- **Versión:** $version")
            appendLine("- **Dispositivo:** $device")
            appendLine()
            appendLine("### Descripción del usuario")
            appendLine(description)
            appendLine()
            appendLine("### Últimos errores internos (logs)")
            appendLine("```text")
            appendLine(logs.take(2000))
            appendLine("```")
        }

        val aiPrompt = buildString {
            appendLine("Actúa como desarrollador senior y analiza el siguiente fallo o mejora en \"Llamada por voz\".")
            appendLine("Identifica la causa probable y propón la corrección exacta en el código.")
            appendLine()
            appendLine("Versión: $version")
            appendLine("Dispositivo: $device")
            appendLine()
            appendLine("Qué ha pasado:")
            appendLine(description)
            appendLine()
            appendLine("Últimos errores internos (logs):")
            appendLine(logs.take(2000))
        }

        val encodedTitle = URLEncoder.encode(title, "UTF-8")
        val encodedBody = URLEncoder.encode(body, "UTF-8")
        val githubUrl = "https://github.com/$GITHUB_REPO/issues/new?title=$encodedTitle&body=$encodedBody&labels=auto-fix"

        AlertDialog.Builder(this)
            .setTitle("Informe técnico listo")
            .setMessage("Versión: $version\nDispositivo: $device\n\nElige cómo enviarlo gratis:")
            .setPositiveButton("Enviar a GitHub") { _, _ ->
                startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(githubUrl)))
            }
            .setNeutralButton("Copiar informe para AI Studio") { _, _ ->
                val clipboard = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                clipboard.setPrimaryClip(ClipData.newPlainText("Informe Llamada por voz", aiPrompt))
                Toast.makeText(this, "Informe copiado al portapapeles", Toast.LENGTH_SHORT).show()
            }
            .setNegativeButton("Cerrar", null)
            .show()
    }

    override fun onStop() {
        super.onStop()
        // Release microphone if the app goes to background (e.g., radio/navigation takes foreground)
        if (isListening) {
            releaseVoiceAndAudioFocus()
        }
    }

    override fun onDestroy() {
        cancelPendingCall()
        releaseToneGenerator()
        releaseVoiceAndAudioFocus()
        try {
            unregisterReceiver(accScreenReceiver)
        } catch (_: Exception) {}
        tts?.shutdown()
        ioExecutor.shutdownNow()
        super.onDestroy()
    }

    companion object {
        const val EXTRA_FROM_STEERING_WHEEL = "extra_from_steering_wheel"
        private const val ACTION_MEDIA_PLAY_FROM_SEARCH = "android.media.action.MEDIA_PLAY_FROM_SEARCH"
        private const val VOICE_AUTO_START_DELAY_MS = 300L
        private const val AUTO_CALL_CONFIRM_DELAY_MS = 1500L
        private const val GITHUB_REPO = "cidlallagosta/Llamada-por-voz"
        private const val PREFS_NAME = "llamada_por_voz_prefs"
        private const val KEY_AUTO_UPDATES = "auto_updates"
        private const val KEY_COLLECT_ERRORS = "collect_errors"
        private const val KEY_LAST_ERROR = "last_error_report"
        private const val KEY_NIGHT_MODE = "night_mode_v2"
        private const val KEY_DISPLAY_MODE = "display_mode"
        private const val MODE_CAR = "car"
        private const val MODE_PHONE = "phone"
        private const val AUTO_UPDATE_THROTTLE_MS = 15L * 60L * 1000L
        private const val KEY_PREFERRED_DIALER_PKG = "preferred_dialer_pkg"
        private const val DIALER_AUTO = "auto"
        private const val DIALER_CHOOSER = "chooser"
        private const val CALL_MODE_DIRECT = 0
        private const val CALL_MODE_CHOOSER = 1
        private const val CALL_MODE_WHATSAPP = 2

        private val MCU_BT_PACKAGES = listOf(
            "com.xyauto.bt",
            "com.syu.bt",
            "com.tw.bt",
            "com.qf.bt",
            "com.nwd.bt",
            "com.ts.bt",
            "com.microntek.bt",
            "com.goodocom.gocsdk",
            "com.fyt.bt",
            "com.dofun.bt",
            "com.zlink.bt",
            "com.bt.phone"
        )

        private val POPULAR_DIALER_PACKAGES = listOf(
            "com.google.android.dialer",
            "com.truecaller",
            "com.callapp.contacts",
            "com.samsung.android.dialer",
            "com.android.dialer",
            "com.android.contacts"
        )
    }
}
