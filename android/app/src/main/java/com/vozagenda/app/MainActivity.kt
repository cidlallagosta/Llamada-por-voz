package com.vozagenda.app

import android.Manifest
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.ContactsContract
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.text.Editable
import android.text.InputType
import android.text.TextWatcher
import android.widget.ArrayAdapter
import android.widget.Button
import android.widget.EditText
import android.widget.ListView
import android.widget.RadioGroup
import android.widget.TextView
import android.widget.Toast
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import java.io.PrintWriter
import java.io.StringWriter
import java.net.URLEncoder
import java.text.Normalizer
import java.util.concurrent.Executors

data class PhoneContact(
    val name: String,
    val number: String,
    val normalizedName: String
) {
    override fun toString(): String = "$name\n$number"
}

class MainActivity : AppCompatActivity() {

    private lateinit var tvStatus: TextView
    private lateinit var tvTranscript: TextView
    private lateinit var btnVoice: Button
    private lateinit var btnOpenContacts: Button
    private lateinit var btnSettings: Button
    private lateinit var rgCallMode: RadioGroup
    private lateinit var etSearch: EditText
    private lateinit var lvContacts: ListView

    private val allContacts = mutableListOf<PhoneContact>()
    private val visibleContacts = mutableListOf<PhoneContact>()
    private lateinit var adapter: ArrayAdapter<PhoneContact>

    private var speechRecognizer: SpeechRecognizer? = null
    private var isListening = false
    private var hasAutoStarted = false

    private val permissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) { grants ->
        val contactsOk = grants[Manifest.permission.READ_CONTACTS] == true ||
            hasPermission(Manifest.permission.READ_CONTACTS)
        val audioOk = grants[Manifest.permission.RECORD_AUDIO] == true ||
            hasPermission(Manifest.permission.RECORD_AUDIO)

        if (contactsOk) {
            loadContacts {
                if (audioOk && !hasAutoStarted) {
                    hasAutoStarted = true
                    startVoiceRecognition()
                }
            }
        } else {
            tvStatus.text = "Permiso de contactos necesario para leer tus agendas."
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        installCrashCollector()

        tvStatus = findViewById(R.id.tvStatus)
        tvTranscript = findViewById(R.id.tvTranscript)
        btnVoice = findViewById(R.id.btnVoice)
        btnOpenContacts = findViewById(R.id.btnOpenContacts)
        btnSettings = findViewById(R.id.btnSettings)
        rgCallMode = findViewById(R.id.rgCallMode)
        etSearch = findViewById(R.id.etSearch)
        lvContacts = findViewById(R.id.lvContacts)

        adapter = ArrayAdapter(this, android.R.layout.simple_list_item_1, visibleContacts)
        lvContacts.adapter = adapter

        btnOpenContacts.setOnClickListener {
            val openAgenda = Intent(Intent.ACTION_VIEW, ContactsContract.Contacts.CONTENT_URI)
            startActivity(Intent.createChooser(openAgenda, "Abrir agenda de contactos"))
        }

        btnSettings.setOnClickListener {
            showSettingsDialog()
        }

        lvContacts.setOnItemClickListener { _, _, position, _ ->
            val contact = visibleContacts.getOrNull(position) ?: return@setOnItemClickListener
            placeCall(contact)
        }

        btnVoice.setOnClickListener {
            if (isListening) {
                stopVoiceRecognition()
            } else {
                startVoiceRecognition()
            }
        }

        etSearch.addTextChangedListener(object : TextWatcher {
            override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) {}
            override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) {
                filterList(s?.toString().orEmpty())
            }
            override fun afterTextChanged(s: Editable?) {}
        })

        ensurePermissionsAndStart()
    }

    private fun hasPermission(permission: String): Boolean {
        return ContextCompat.checkSelfPermission(this, permission) == PackageManager.PERMISSION_GRANTED
    }

    private fun ensurePermissionsAndStart() {
        val needed = listOf(
            Manifest.permission.READ_CONTACTS,
            Manifest.permission.RECORD_AUDIO,
            Manifest.permission.CALL_PHONE
        ).filter { !hasPermission(it) }

        if (needed.isEmpty()) {
            loadContacts {
                if (!hasAutoStarted) {
                    hasAutoStarted = true
                    startVoiceRecognition()
                }
            }
        } else {
            permissionLauncher.launch(needed.toTypedArray())
        }
    }

    private fun loadContacts(onLoaded: () -> Unit) {
        Executors.newSingleThreadExecutor().execute {
            val loaded = mutableListOf<PhoneContact>()
            val seen = HashSet<String>()
            // Reads contacts from ALL synced accounts (Google Contacts, Samsung, Outlook, SIM, etc.)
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
                        loaded.add(PhoneContact(name, rawNum, normalizeText(name)))
                    }
                }
            }

            runOnUiThread {
                allContacts.clear()
                allContacts.addAll(loaded)
                filterList(etSearch.text?.toString().orEmpty())
                tvStatus.text = "${allContacts.size} contactos listos (Google y otras agendas)."
                onLoaded()
            }
        }
    }

    private fun startVoiceRecognition() {
        if (!hasPermission(Manifest.permission.RECORD_AUDIO)) {
            permissionLauncher.launch(arrayOf(Manifest.permission.RECORD_AUDIO))
            return
        }
        if (!SpeechRecognizer.isRecognitionAvailable(this)) {
            tvStatus.text = "Reconocimiento de voz no disponible en este dispositivo."
            return
        }

        speechRecognizer?.destroy()
        speechRecognizer = SpeechRecognizer.createSpeechRecognizer(this).apply {
            setRecognitionListener(object : RecognitionListener {
                override fun onReadyForSpeech(params: Bundle?) {
                    isListening = true
                    btnVoice.text = "Escuchando..."
                    tvStatus.text = "Te escucho: di el nombre del contacto"
                }
                override fun onBeginningOfSpeech() {}
                override fun onRmsChanged(rmsdB: Float) {}
                override fun onBufferReceived(buffer: ByteArray?) {}
                override fun onEndOfSpeech() {
                    isListening = false
                    btnVoice.text = "Nombrar"
                }
                override fun onError(error: Int) {
                    isListening = false
                    btnVoice.text = "Nombrar"
                    tvStatus.text = "Pulsa el icono y di el nombre del contacto"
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
                    btnVoice.text = "Nombrar"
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
        speechRecognizer?.startListening(intent)
    }

    private fun stopVoiceRecognition() {
        speechRecognizer?.stopListening()
        isListening = false
        btnVoice.text = "Nombrar"
    }

    private fun handleSpokenName(rawSpoken: String) {
        if (rawSpoken.isBlank()) return
        tvTranscript.text = "«$rawSpoken»"

        val query = stripSpanishCommandPrefix(normalizeText(rawSpoken))
        if (query.length < 2) {
            tvStatus.text = "No entendí el nombre. Inténtalo de nuevo."
            return
        }

        val ranked = allContacts
            .map { contact -> contact to matchScore(query, contact.normalizedName) }
            .filter { it.second >= 0.65 }
            .sortedByDescending { it.second }

        if (ranked.isEmpty()) {
            tvStatus.text = "No encontré ningún contacto para «$query»."
            etSearch.setText(query)
            return
        }

        val best = ranked.first()
        val isUniqueBest = ranked.size == 1 ||
            (best.second >= 0.85 && best.second - ranked[1].second >= 0.14)

        if (isUniqueBest) {
            tvStatus.text = "Llamando a ${best.first.name}..."
            placeCall(best.first)
        } else {
            visibleContacts.clear()
            visibleContacts.addAll(ranked.take(8).map { it.first })
            adapter.notifyDataSetChanged()
            tvStatus.text = "Varios contactos coinciden. Pulsa uno para llamar."
        }
    }

    private fun placeCall(contact: PhoneContact) {
        val number = sanitizePhone(contact.number)
        if (number.isEmpty()) return

        when (rgCallMode.checkedRadioButtonId) {
            R.id.rbWhatsApp -> {
                val digitsOnly = number.replace(Regex("[^\\d]"), "")
                startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("https://wa.me/$digitsOnly")))
            }
            R.id.rbChooser -> {
                val dialIntent = Intent(Intent.ACTION_DIAL, Uri.parse("tel:$number"))
                startActivity(Intent.createChooser(dialIntent, "Llamar a ${contact.name} con..."))
            }
            else -> {
                val action = if (hasPermission(Manifest.permission.CALL_PHONE)) {
                    Intent.ACTION_CALL
                } else {
                    Intent.ACTION_DIAL
                }
                startActivity(Intent(action, Uri.parse("tel:$number")))
            }
        }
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
        val nfd = Normalizer.normalize(input.lowercase(), Normalizer.Form.NFD)
        return nfd
            .replace(Regex("\\p{InCombiningDiacriticalMarks}+"), "")
            .replace(Regex("[^\\p{L}\\p{N}\\s]"), " ")
            .replace(Regex("\\s+"), " ")
            .trim()
    }

    private fun stripSpanishCommandPrefix(text: String): String {
        val prefixes = listOf(
            "por favor llama a ", "llama a ", "llamar a ",
            "marca a ", "marcar a ", "llama al ", "llamar al ",
            "telefono de ", "llama ", "llamar "
        )
        for (p in prefixes) {
            if (text.startsWith(p)) return text.removePrefix(p).trim()
        }
        return text
    }

    private fun matchScore(query: String, target: String): Double {
        if (query == target) return 1.0
        if (target.startsWith(query)) return 0.92
        val qTokens = query.split(" ").filter { it.length >= 2 }
        val tTokens = target.split(" ").filter { it.isNotEmpty() }
        if (qTokens.isNotEmpty() && tTokens.isNotEmpty()) {
            val matched = qTokens.count { qt ->
                tTokens.any { nt -> nt == qt || nt.startsWith(qt) || levenshteinSimilarity(qt, nt) >= 0.78 }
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
            packageManager.getPackageInfo(packageName, 0).versionName ?: "1.0"
        } catch (_: Exception) {
            "1.0"
        }
    }

    private fun getDeviceModel(): String {
        val manufacturer = Build.MANUFACTURER.replaceFirstChar { it.uppercase() }
        return "$manufacturer ${Build.MODEL} (Android ${Build.VERSION.RELEASE})"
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

    private fun showSettingsDialog() {
        val prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val items = arrayOf(
            "Recibir avisos de actualización",
            "Recopilar errores y fallos"
        )
        val checked = booleanArrayOf(
            prefs.getBoolean(KEY_AUTO_UPDATES, true),
            prefs.getBoolean(KEY_COLLECT_ERRORS, true)
        )

        AlertDialog.Builder(this)
            .setTitle("Ajustes · Llamada por voz")
            .setMultiChoiceItems(items, checked) { _, which, isChecked ->
                checked[which] = isChecked
            }
            .setPositiveButton("Guardar") { _, _ ->
                prefs.edit()
                    .putBoolean(KEY_AUTO_UPDATES, checked[0])
                    .putBoolean(KEY_COLLECT_ERRORS, checked[1])
                    .apply()
                Toast.makeText(this, "Ajustes guardados", Toast.LENGTH_SHORT).show()
            }
            .setNeutralButton("Reportar fallo o mejora") { _, _ ->
                showFeedbackDialog()
            }
            .setNegativeButton("Cerrar", null)
            .show()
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
            .setMessage("Se recopilará automáticamente la versión, tu dispositivo y los últimos errores internos.")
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
        val githubUrl = "https://github.com/?title=$encodedTitle&body=$encodedBody"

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

    override fun onDestroy() {
        speechRecognizer?.destroy()
        super.onDestroy()
    }

    companion object {
        private const val PREFS_NAME = "llamada_por_voz_prefs"
        private const val KEY_AUTO_UPDATES = "auto_updates"
        private const val KEY_COLLECT_ERRORS = "collect_errors"
        private const val KEY_LAST_ERROR = "last_error_report"
    }
}
