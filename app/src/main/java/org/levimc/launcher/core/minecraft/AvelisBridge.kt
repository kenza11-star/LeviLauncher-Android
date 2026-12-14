package org.levimc.launcher.core.minecraft

import android.app.AlertDialog
import android.graphics.Color
import android.graphics.Typeface
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.text.InputType
import android.view.Gravity
import android.view.InputDevice
import android.view.KeyCharacterMap
import android.view.KeyEvent
import android.view.ViewGroup
import android.widget.CheckBox
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import org.levimc.launcher.preloader.PreloaderInput
import java.net.URI
import java.util.UUID
import java.util.concurrent.CompletableFuture
import java.util.concurrent.TimeUnit

/** Foreground-only, explicitly enabled control for private worlds. No credentials are persisted. */
internal class AvelisBridge(private val activity: MinecraftActivity) {
    private val ui = Handler(Looper.getMainLooper())
    private val http = OkHttpClient.Builder().callTimeout(5, TimeUnit.SECONDS)
        .followRedirects(false).followSslRedirects(false).build()
    private var label: TextView? = null
    @Volatile private var generation = 0
    @Volatile private var running = false
    @Volatile private var armed = false
    @Volatile private var ready = false
    private var held: Int? = null
    private var heldSince = 0L
    private var completion: CompletableFuture<JSONObject>? = null
    private var currentAction: String? = null
    private var dialog: AlertDialog? = null
    private var loop: Thread? = null
    private val heartbeat = object : Runnable {
        override fun run() {
            ready = canControl()
            if (!ready && held != null) release(false, "Game lost focus or opened menu")
            if (running) ui.postDelayed(this, 150)
        }
    }

    fun attach() {
        if (label != null) return
        val root = activity.findViewById<FrameLayout>(android.R.id.content) ?: return
        val view = TextView(activity).apply {
            setTextColor(Color.WHITE)
            setBackgroundColor(0xD91B2025.toInt())
            textSize = 12f
            typeface = Typeface.DEFAULT_BOLD
            setPadding(dp(12), dp(10), dp(12), dp(10))
            minHeight = dp(44)
            elevation = dp(120).toFloat()
            text = "AI LINK  ·  Offline"
            contentDescription = "AvelisMC AI connection settings"
            setOnClickListener { if (running) stop() else showSettings() }
        }
        val params = FrameLayout.LayoutParams(-2, -2, Gravity.TOP or Gravity.CENTER_HORIZONTAL)
        params.topMargin = dp(12)
        root.addView(view, params)
        label = view
    }
    private fun dp(n: Int) = (n * activity.resources.displayMetrics.density + .5f).toInt()
    private fun showSettings() {
        if (dialog?.isShowing == true) return
        val content = LinearLayout(activity).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(20), dp(8), dp(20), 0)
        }
        val endpoint = EditText(activity).apply { hint = "https://your-gateway.example"; inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI }
        val token = EditText(activity).apply { hint = "Device pairing token"; inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD }
        val consent = CheckBox(activity).apply { text = "I am in my private world and allow short AI movement inputs." }
        content.addView(endpoint); content.addView(token); content.addView(consent)
        val d = AlertDialog.Builder(activity).setTitle("AvelisMC · AI Bridge").setView(content)
            .setNegativeButton("Cancel", null).setPositiveButton("Connect", null).create()
        dialog = d
        d.setOnDismissListener { if (dialog === d) dialog = null }
        d.show()
        d.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener {
            val raw = endpoint.text.toString().trim().trimEnd('/')
            val uri = runCatching { URI(raw) }.getOrNull()
            if (uri == null || uri.scheme != "https" || uri.host.isNullOrEmpty() ||
                uri.userInfo != null || uri.query != null || uri.fragment != null || !uri.path.isNullOrEmpty()) {
                endpoint.error = "Enter an HTTPS gateway origin only"; return@setOnClickListener
            }
            val secret = token.text.toString().trim()
            if (secret.length < 32) { token.error = "Use a token of at least 32 characters"; return@setOnClickListener }
            val allow = consent.isChecked
            d.dismiss()
            start(raw, secret, allow)
        }
    }
    private fun start(origin: String, secret: String, allow: Boolean) {
        stop()
        val epoch = ++generation
        val session = UUID.randomUUID().toString()
        running = true
        armed = allow
        label?.text = "AI LINK  ·  Connecting"
        ui.post(heartbeat)
        loop = Thread({
            var ack: JSONObject? = null
            var delay = 900L
            while (running && generation == epoch && !Thread.currentThread().isInterrupted) {
                try {
                    val data = JSONObject().put("session",session).put("ready",ready)
                    ack?.let { data.put("ack",it) }
                    val request = Request.Builder().url(origin + "/device/poll")
                        .header("Authorization","Bearer " + secret)
                        .post(data.toString().toRequestBody("application/json".toMediaType())).build()
                    val response = http.newCall(request).execute().use {
                        if (!it.isSuccessful) throw java.io.IOException("Gateway HTTP " + it.code)
                        JSONObject(it.body?.string() ?: throw java.io.IOException("Empty response"))
                    }
                    ack = null
                    delay = 900L
                    val clients = response.optJSONArray("clients")
                    val names = (0 until minOf(clients?.length() ?: 0,3)).map { clients!!.optString(it).take(24) }
                    ui.post {
                        if (generation == epoch && running) {
                            val icons = names.joinToString("  ") { name ->
                                val icon = when { name.contains("claude",true) -> "◈"; name.contains("gpt",true) || name.contains("chatgpt",true) -> "◎"; name.contains("codex",true) -> "⌘"; name.contains("gemini",true) -> "✦"; else -> "◇" }
                                icon + " " + name
                            }
                            label?.text = (if (icons.isEmpty()) "AI LINK · No recent AI" else icons) + (if (armed) "  ·  AI enabled" else "  ·  Manual") + "\nTap to disconnect"
                        }
                    }
                    val action = response.optJSONObject("action")
                    if (action != null) {
                        val future = CompletableFuture<JSONObject>()
                        ui.post { execute(epoch,action,future) }
                        ack = try { future.get(2,TimeUnit.SECONDS) }
                            catch (_: Exception) {
                                future.cancel(false)
                                ui.post { if (generation == epoch) release(false,"Input timed out") }
                                result(action.optString("id"),false,"Input timed out")
                            }
                    }
                } catch (_: InterruptedException) { break }
                catch (_: Exception) {
                    ui.post {
                        if (generation == epoch && running) {
                            pauseControl()
                            label?.text = "AI LINK  ·  Reconnecting (manual)\nTap to disconnect"
                        }
                    }
                    delay = minOf(delay * 2,8000L)
                }
                try { Thread.sleep(delay) } catch (_: InterruptedException) { break }
            }
        },"AvelisMC-relay").apply { isDaemon = true; start() }
    }
    private fun canControl(): Boolean = running && armed && activity.hasWindowFocus() &&
        !activity.isFinishing && !activity.isDestroyed && PreloaderInput.isHudScreenOpen() &&
        !PreloaderInput.isShowingMenu() && !PreloaderInput.isPauseMenuOpen()
    private fun execute(epoch: Int, action: JSONObject, future: CompletableFuture<JSONObject>) {
        if (future.isCancelled) return
        val id = action.optString("id")
        val code = when (action.optString("direction")) {
            "forward" -> KeyEvent.KEYCODE_W; "back" -> KeyEvent.KEYCODE_S
            "left" -> KeyEvent.KEYCODE_A; "right" -> KeyEvent.KEYCODE_D
            "jump" -> KeyEvent.KEYCODE_SPACE; else -> null
        }
        val duration = action.optInt("durationMs",0)
        if (epoch != generation || !canControl() || held != null || code == null || duration !in 80..800) {
            future.complete(result(id,false,"Local game not ready or invalid input")); return
        }
        currentAction = id; completion = future; held = code; heldSince = SystemClock.uptimeMillis()
        try {
            sendKey(code,true)
            label?.text = action.optString("client").take(24) + " · " + action.optString("direction") + "\nTap to disconnect"
            ui.postDelayed({ if (completion === future) release(true,"Input dispatched; world position not verified") },duration.toLong())
        } catch (_: Exception) { release(false,"Input dispatch failed") }
    }
    private fun sendKey(code: Int, down: Boolean) {
        activity.dispatchInbuiltKeyEvent(KeyEvent(heldSince,SystemClock.uptimeMillis(),
            if (down) KeyEvent.ACTION_DOWN else KeyEvent.ACTION_UP,code,0,0,
            KeyCharacterMap.VIRTUAL_KEYBOARD,0,0,InputDevice.SOURCE_KEYBOARD))
    }
    private fun result(id: String, ok: Boolean, message: String) =
        JSONObject().put("id",id).put("ok",ok).put("message",message)
    private fun release(ok: Boolean, message: String) {
        var success = ok
        try { held?.let { sendKey(it,false) } } catch (_: Exception) { success = false }
        held = null
        completion?.complete(result(currentAction.orEmpty(),success,if (success) message else "Input stopped or failed"))
        completion = null; currentAction = null
    }
    fun pauseControl() {
        armed = false; ready = false
        release(false,"Manual takeover")
        if (running) label?.text = "AI LINK  ·  Manual\nTap to disconnect"
    }
    fun stop() {
        ++generation
        running = false; armed = false; ready = false
        ui.removeCallbacks(heartbeat)
        release(false,"Disconnected")
        loop?.interrupt(); loop = null
        http.dispatcher.cancelAll()
        label?.text = "AI LINK  ·  Offline"
    }
    fun dispose() {
        dialog?.dismiss()
        stop()
        label?.let { (it.parent as? ViewGroup)?.removeView(it) }
        label = null
    }
}
