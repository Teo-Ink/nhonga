package mz.co.nhonga.smscode

import android.app.Activity
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.util.Base64
import androidx.core.content.ContextCompat
import com.google.android.gms.auth.api.phone.SmsRetriever
import com.google.android.gms.common.api.CommonStatusCodes
import com.google.android.gms.common.api.Status
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.security.MessageDigest

private const val CONSENT_REQUEST = 48231

/**
 * Hands the sign-in SMS to the app without the permission to read messages.
 * Google Play services watches for one message, for five minutes at most:
 *  - ending in this app's hash: delivered by itself (SMS Retriever);
 *  - any other with a code: Android first asks the person (SMS User Consent).
 */
class SmsCodeModule : Module() {
  private var receiver: BroadcastReceiver? = null

  override fun definition() = ModuleDefinition {
    Name("NhongaSmsCode")

    Events("onMessage")

    // The 11 characters that tell Google Play services a message is for this app.
    Function("appHash") {
      runCatching { appHash() }.getOrNull()
    }

    Function("listen") { ask: Boolean ->
      runCatching { listen(ask) }.isSuccess
    }

    Function("stop") {
      stop()
    }

    OnActivityResult { _, payload ->
      if (payload.requestCode == CONSENT_REQUEST && payload.resultCode == Activity.RESULT_OK) {
        deliver(payload.data?.getStringExtra(SmsRetriever.EXTRA_SMS_MESSAGE))
      }
    }

    OnDestroy {
      stop()
    }
  }

  private fun context(): Context? = appContext.reactContext?.applicationContext

  private fun deliver(message: String?) {
    if (message != null) sendEvent("onMessage", mapOf("message" to message))
  }

  private fun listen(ask: Boolean) {
    val context = context() ?: return
    stop()
    val waiting = object : BroadcastReceiver() {
      override fun onReceive(ctx: Context, intent: Intent) {
        if (intent.action == SmsRetriever.SMS_RETRIEVED_ACTION) intent.extras?.let { received(it) }
      }
    }
    // Only Google Play services may send this broadcast: SEND_PERMISSION.
    ContextCompat.registerReceiver(
      context,
      waiting,
      IntentFilter(SmsRetriever.SMS_RETRIEVED_ACTION),
      SmsRetriever.SEND_PERMISSION,
      null,
      ContextCompat.RECEIVER_EXPORTED
    )
    receiver = waiting
    val client = SmsRetriever.getClient(context)
    if (ask) client.startSmsUserConsent(null) else client.startSmsRetriever()
  }

  @Suppress("DEPRECATION")
  private fun received(extras: Bundle) {
    val status = extras.get(SmsRetriever.EXTRA_STATUS) as? Status ?: return
    if (status.statusCode != CommonStatusCodes.SUCCESS) return
    val message = extras.getString(SmsRetriever.EXTRA_SMS_MESSAGE)
    if (message != null) {
      deliver(message)
      return
    }
    // No text yet: Android shows its own question, and the answer comes back
    // through OnActivityResult.
    val question = extras.get(SmsRetriever.EXTRA_CONSENT_INTENT) as? Intent ?: return
    runCatching { appContext.currentActivity?.startActivityForResult(question, CONSENT_REQUEST) }
  }

  private fun stop() {
    val waiting = receiver ?: return
    receiver = null
    runCatching { context()?.unregisterReceiver(waiting) }
  }

  @Suppress("DEPRECATION")
  private fun appHash(): String? {
    val context = context() ?: return null
    val name = context.packageName
    val signatures = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      context.packageManager
        .getPackageInfo(name, PackageManager.GET_SIGNING_CERTIFICATES)
        .signingInfo?.apkContentsSigners
    } else {
      context.packageManager.getPackageInfo(name, PackageManager.GET_SIGNATURES).signatures
    }
    val certificate = signatures?.firstOrNull()?.toCharsString() ?: return null
    val digest = MessageDigest.getInstance("SHA-256").digest("$name $certificate".toByteArray())
    return Base64.encodeToString(digest, Base64.NO_PADDING or Base64.NO_WRAP).substring(0, 11)
  }
}
