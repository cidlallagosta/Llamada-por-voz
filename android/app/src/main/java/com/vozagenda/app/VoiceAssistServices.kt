package com.vozagenda.app

import android.app.SearchManager
import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.service.voice.VoiceInteractionService
import android.service.voice.VoiceInteractionSession
import android.service.voice.VoiceInteractionSessionService
import android.speech.RecognitionService
import android.speech.SpeechRecognizer

/**
 * Allows Android 10-13 (including SC9863A head units) to select "Llamada por voz"
 * as the system Digital Assistant / Voice Input app for the Fiat Panda CAN-Bus
 * steering-wheel voice button (KEYCODE_VOICE_ASSIST / ACTION_ASSIST).
 */
class CarVoiceInteractionService : VoiceInteractionService()

class CarVoiceInteractionSessionService : VoiceInteractionSessionService() {
    override fun onNewSession(args: Bundle?): VoiceInteractionSession {
        return CarVoiceInteractionSession(this)
    }
}

class CarVoiceInteractionSession(context: Context) : VoiceInteractionSession(context) {
    override fun onShow(args: Bundle?, showFlags: Int) {
        super.onShow(args, showFlags)
        val launchIntent = Intent(context, MainActivity::class.java).apply {
            action = Intent.ACTION_ASSIST
            addFlags(
                Intent.FLAG_ACTIVITY_NEW_TASK or
                    Intent.FLAG_ACTIVITY_SINGLE_TOP or
                    Intent.FLAG_ACTIVITY_CLEAR_TOP
            )
            val query = args?.getString(SearchManager.QUERY)
                ?: args?.getString(Intent.EXTRA_TEXT)
            if (!query.isNullOrBlank()) {
                putExtra(SearchManager.QUERY, query)
            }
            putExtra(MainActivity.EXTRA_FROM_STEERING_WHEEL, true)
        }
        try {
            context.startActivity(launchIntent)
        } catch (_: Exception) {
            // Ignore launch failures during locked/shutting-down transitions
        }
        hide()
        finish()
    }
}

/**
 * Minimal RecognitionService declaration required by Android 10-11 VoiceInteractionServiceInfo
 * validation so head-unit settings always accept this app as a valid assistant.
 */
class CarVoiceRecognitionService : RecognitionService() {
    override fun onStartListening(recognizerIntent: Intent?, listener: Callback?) {
        val launchIntent = Intent(this, MainActivity::class.java).apply {
            action = Intent.ACTION_VOICE_COMMAND
            addFlags(
                Intent.FLAG_ACTIVITY_NEW_TASK or
                    Intent.FLAG_ACTIVITY_SINGLE_TOP or
                    Intent.FLAG_ACTIVITY_CLEAR_TOP
            )
            putExtra(MainActivity.EXTRA_FROM_STEERING_WHEEL, true)
        }
        try {
            startActivity(launchIntent)
        } catch (_: Exception) {
            // Ignore launch failures
        }
        try {
            listener?.error(SpeechRecognizer.ERROR_CLIENT)
        } catch (_: Exception) {
            // Ignore dead binder callbacks
        }
    }

    override fun onCancel(listener: Callback?) {
        // No background recognition session held
    }

    override fun onStopListening(listener: Callback?) {
        // No background recognition session held
    }
}
