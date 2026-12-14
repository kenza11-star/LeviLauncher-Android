package org.levimc.launcher.core.minecraft

import android.app.AlertDialog
import android.graphics.Color
import android.graphics.Bitmap
import android.view.PixelCopy
import android.view.SurfaceView
import android.view.View
import android.util.Base64
import java.io.ByteArrayOutputStream
import java.util.concurrent.Executors
import android.graphics.Typeface
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.text.InputType
import android.view.Gravity
import android.view.InputDevice
import android.view.KeyCharacterMap
import android.view.KeyEvent
import android.view.MotionEvent
import org.json.JSONArray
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
import org.levimc.launcher.core.mods.inbuilt.nativemod.PojavControlsMod
import org.levimc.pojavcontrols.PojavControls
import java.net.URI
import java.util.UUID
import java.util.concurrent.CompletableFuture
import java.util.concurrent.TimeUnit

/** Foreground-only, explicitly enabled control for private worlds. No credentials are persisted. */
internal class AvelisBridge(private val activity: MinecraftActivity) {
    private val ui = Handler(Looper.getMainLooper())
    private val http = OkHttpClient.Builder().callTimeout(5, TimeUnit.SECONDS)
        .followRedirects(false).followSslRedirects(false).build()
    private var hud: AvelisHud? = null
    @Volatile private var dashboardRequested = false
    @Volatile private var generation = 0
    @Volatile private var running = false
    @Volatile private var armed = false
    @Volatile private var ready = false
    @Volatile private var sequenceReady = false
    @Volatile private var sequenceAck: JSONObject? = null
    private val actionSequence = AvelisActionSequence(activity, ui, { canControl() && PojavControls.isEnabled() && SystemClock.elapsedRealtime() - lastRelayResponse <= 2500L }, { id, ok, count, message ->
        sequenceAck = result(id,ok,message).put("completed",count)
    })
    @Volatile private var visionAllowed = false
    @Volatile private var worldAllowed = false
    @Volatile private var guiAllowed = false
    @Volatile private var guiMode = "blocked"
    @Volatile private var guiAck: JSONObject? = null
    private var guiSession: String? = null
    private var guiUntil = 0L
    private var guiPending: String? = null
    private var guiKey: Int? = null
    private var guiButton: Int? = null
    private var guiTicket: String? = null
    private var guiTicketAt = 0L
    @Volatile private var visionReady = false
    @Volatile private var observation: JSONObject? = null
    @Volatile private var visionAck: JSONObject? = null
    private var captureId: String? = null
    private val imageWorker = Executors.newSingleThreadExecutor()
    private var held: Int? = null
    private val continuousKeys = linkedSetOf<Int>()
    private var continuousId: String? = null
    private var continuousAck: JSONObject? = null
    private var continuousDeadline = 0L
    private var nativeContinuous = false
    @Volatile private var lastRelayResponse = 0L
    @Volatile private var remoteAck: JSONObject? = null
    private var heldSince = 0L
    private var completion: CompletableFuture<JSONObject>? = null
    private var currentAction: String? = null
    private var dialog: AlertDialog? = null
    private var loop: Thread? = null
    private val heartbeat = object : Runnable {
        override fun run() {
            if (lastRelayResponse > 0L && SystemClock.elapsedRealtime()-lastRelayResponse > 2500L && (armed || visionAllowed)) {
                pauseControl()
                visionAllowed=false; worldAllowed=false; guiAllowed=false; visionReady=false
                visionAck=null; captureId=null
                hud?.state("RECONNECT",true,"Relay timed out; reconnect to arm")
            }
            updateGuiMode()
            ready = canControl() && guiSession == null
            val hud = PreloaderInput.isHudScreenOpen()
            val menu = PreloaderInput.isShowingMenu() || PreloaderInput.isPauseMenuOpen()
            val text = activity.isTextWidgetActive()
            visionReady = canSee()
            sequenceReady = ready && PojavControls.isEnabled()
            observation = JSONObject().put("hud", hud).put("menu", menu).put("textInput", text).put("gui",guiMode=="menu").also { info ->
                if (visionReady) activity.avelisHotbarCounts()?.let { counts ->
                    info.put("hotbar", JSONArray().also { array -> counts.forEach { array.put(it) } })
                }
            }
            actionSequence.watchdog()
            if (!visionReady) { visionAck = null; captureId = null }
            if (!ready && held != null) release(false, "Game lost focus or opened menu")
            if (continuousId != null && (!ready || SystemClock.elapsedRealtime() >= continuousDeadline ||
                        SystemClock.elapsedRealtime() - lastRelayResponse > 2500L)) {
                pauseControl()
            }
            if (running) ui.postDelayed(this, 150)
        }
    }

    fun attach() {
        if (hud != null) return
        val root = activity.findViewById<FrameLayout>(android.R.id.content) ?: return
        hud=AvelisHud(activity, {
            stop(); showSettings()
        }, {
            stop()
        }, { visible ->
            dashboardRequested=visible
            if(visible)pauseControl()
        }).also { it.attach(root) }
    }
    private fun dp(n: Int) = (n * activity.resources.displayMetrics.density + .5f).toInt()
    private fun gatewayOrigin(raw: String): String? {
        val uri = runCatching { URI(raw.trim().trimEnd('/')) }.getOrNull() ?: return null
        if (uri.scheme != "https" || uri.host.isNullOrEmpty() || uri.userInfo != null ||
            uri.query != null || uri.fragment != null || uri.port !in -1..65535 ||
            uri.rawPath !in setOf("", "/mcp", "/device/poll")) return null
        return "https://${uri.rawAuthority}"
    }

    private class RelayHttpException(val status: Int) : java.io.IOException("Gateway HTTP $status")

    private fun relayFailureMessage(error: Exception): String = when (error) {
        is RelayHttpException -> when (error.status) {
            401, 403 -> "HTTP ${error.status}: check device pairing token"
            404 -> "HTTP 404: check gateway URL"
            429 -> "HTTP 429: gateway rate limited"
            503 -> "HTTP 503: gateway unavailable"
            else -> "Gateway HTTP ${error.status}"
        }
        is java.net.UnknownHostException -> "DNS lookup failed; check internet and URL"
        is java.net.SocketTimeoutException -> "Gateway connection timed out"
        is javax.net.ssl.SSLException -> "Gateway TLS connection failed"
        is java.net.ConnectException -> "Cannot connect to gateway"
        else -> if (error.message == "Relay response too old") "Gateway response too slow" else "Relay connection failed"
    }

    private fun showSettings() {
        if (dialog?.isShowing == true) return
        val content = LinearLayout(activity).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(20), dp(8), dp(20), 0)
        }
        val endpoint = EditText(activity).apply { hint = "HTTPS gateway or MCP URL"; setText("https://avelismc.kennkouu1.workers.dev"); inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI }
        val token = EditText(activity).apply { hint = "Device pairing token"; inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD }
        val consent = CheckBox(activity).apply { text = "I am in my private world and allow AI movement and camera control." }
        val visionConsent = CheckBox(activity).apply { text = "Allow AI to request screenshots of my private Minecraft gameplay." }
        val worldConsent = CheckBox(activity).apply { text = "Share coordinates, main inventory and nearby block map (private telemetry pack)." }
        val guiConsent = CheckBox(activity).apply { text = "Allow AI inventory and crafting GUI interaction in this private world." }
        content.addView(endpoint); content.addView(token); content.addView(consent); content.addView(visionConsent); content.addView(worldConsent); content.addView(guiConsent)
        val scroll=android.widget.ScrollView(activity).apply { addView(content) }
        val d = AlertDialog.Builder(activity).setTitle("AvelisMC · AI Bridge").setView(scroll)
            .setNegativeButton("Cancel", null).setPositiveButton("Connect", null).create()
        dialog = d
        d.setOnDismissListener { if (dialog === d) dialog = null }
        d.show()
        d.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener {
            val raw = gatewayOrigin(endpoint.text.toString())
            if (raw == null) {
                endpoint.error = "Enter an HTTPS gateway or /mcp URL"; return@setOnClickListener
            }
            val secret = token.text.toString().trim()
            if (secret.length < 32) { token.error = "Use a token of at least 32 characters"; return@setOnClickListener }
            val allow = consent.isChecked
            d.dismiss()
            start(raw, secret, allow, visionConsent.isChecked, worldConsent.isChecked, guiConsent.isChecked)
        }
    }
    private fun start(origin: String, secret: String, allow: Boolean, shareVision: Boolean, shareWorld: Boolean, allowGui: Boolean) {
        stop()
        val epoch = ++generation
        val session = UUID.randomUUID().toString()
        lastRelayResponse = 0L
        remoteAck = null
        running = true
        armed = allow
        visionAllowed = shareVision
        worldAllowed = shareWorld && shareVision
        guiAllowed = allowGui && allow && shareVision
        val worldReader = AvelisWorldTelemetry(listOfNotNull(activity.filesDir,activity.getExternalFilesDir(null)))
        hud?.state("CONNECTING",true,"Establishing relay")
        ui.post(heartbeat)
        loop = Thread({
            var ack: JSONObject? = null
            var delay = 350L
            var bytes = 0L
            var acceptedWorldTime: Long? = null
            while (running && generation == epoch && !Thread.currentThread().isInterrupted) {
                try {
                    val data = JSONObject().put("session",session).put("ready",ready).put("visionReady",visionReady)
                    data.put("sequenceReady", sequenceReady)
                    data.put("dashboard",dashboardRequested)
                    data.put("guiMode",guiMode)
                    guiAck?.let { data.put("guiAck",it) }
                    val world = if (worldAllowed && visionReady && guiMode!="menu") worldReader.read() else null
                    data.put("worldTelemetryReady", world != null)
                    if(world==null)acceptedWorldTime=null
                    else {
                        val t=world.optLong("t",-1L)
                        if(acceptedWorldTime==t && t>0L)data.put("worldFrameRef",t)
                        else data.put("worldFrame",world)
                    }
                    sequenceAck?.let { data.put("sequenceAck",it) }
                    observation?.let { data.put("observation",it) }
                    val sentVision = if (visionReady) visionAck else null
                    sentVision?.let { data.put("visionAck",it) }
                    ack?.let { data.put("ack",it) }
                    remoteAck?.let { data.put("movementAck",it) }
                    val payload=data.toString()
                    bytes+=payload.toByteArray(Charsets.UTF_8).size.toLong()
                    val requestStarted = SystemClock.elapsedRealtime()
                    val request = Request.Builder().url(origin + "/device/poll")
                        .header("Authorization","Bearer " + secret)
                        .post(payload.toRequestBody("application/json".toMediaType())).build()
                    val response = http.newCall(request).execute().use {
                        if (!it.isSuccessful) throw RelayHttpException(it.code)
                        val body=it.body ?: throw java.io.IOException("Empty response")
                        val source=body.source()
                        if(source.request(131073L))throw java.io.IOException("Relay response too large")
                        val raw=source.readUtf8()
                        bytes+=raw.toByteArray(Charsets.UTF_8).size.toLong()
                        JSONObject(raw)
                    }
                    if (generation != epoch || !running) break
                    val arrived=SystemClock.elapsedRealtime()
                    val latency=arrived-requestStarted
                    if(latency>2000L)throw java.io.IOException("Relay response too old")
                    lastRelayResponse=arrived
                    acceptedWorldTime=response.optLong("worldAck",-1L).takeIf { it>0L && it==world?.optLong("t") }
                    val traffic=bytes
                    if (sentVision != null && visionAck === sentVision) visionAck = null
                    ack = null
                    delay = response.optLong("pollAfterMs",350L).coerceIn(350L,1200L)
                    val clients = response.optJSONArray("clients")
                    val names = (0 until minOf(clients?.length() ?: 0,3)).map { clients!!.optString(it).take(24) }
                    ui.post {
                        if (generation == epoch && running && SystemClock.elapsedRealtime()-arrived<=2000L) {
                            val lease=response.optJSONObject("guiLease")
                            if (lease==null && guiSession!=null) clearGui()
                            response.optJSONObject("guiAction")?.let { if(lease!=null) executeGui(it,lease) }
                            response.optJSONObject("capture")?.let { capture(epoch,it.optString("id"),it.optString("scope","hud")) }
                            val move = response.optJSONObject("movement")
                            applyContinuous(move)
                            val sequence = response.optJSONObject("sequence")
                            actionSequence.update(sequence)
                            if (sequence == null) sequenceAck = null
                            val survival = response.optJSONObject("survival")
                            val building = response.optJSONObject("building")
                            val activityText = if (building != null) " · BUILD " + building.optInt("verified") + "/" + building.optInt("total")
                            else if (survival != null) " · " + survival.optString("phase").take(24)
                            else if (guiSession != null) " · GUI" else if (actionSequence.active) " · " + actionSequence.progress
                            else if (continuousId != null && move != null)
                                " · " + move.optJSONArray("keys")?.let { arr ->
                                    (0 until arr.length()).joinToString("+") { arr.optString(it) }
                                }.orEmpty()
                            else if (armed) "  ·  AI enabled" else "  ·  Manual"
                            val navigation = response.optJSONObject("navigation")
                            val fps = try {
                                val mod=org.levimc.launcher.core.mods.inbuilt.nativemod.FpsMod.nativeIsInitialized()
                                if(mod)org.levimc.launcher.core.mods.inbuilt.nativemod.FpsMod.nativeGetFps().takeIf { it>0 } else null
                            } catch (_:LinkageError){null} catch (_:Exception){null}
                            val mode=if(armed)"AI ACTIVE" else if(visionReady)"OBSERVE" else "MANUAL"
                            hud?.update(mode,names,activityText.trim(' ','·')+(if(navigation!=null)" · NAV" else ""),
                                if(visionReady)world else null,latency,traffic,fps,response.optJSONObject("dashboard"),
                                response.optBoolean("persistence"),response.optBoolean("ledgerError"))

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
                catch (error: Exception) {
                    acceptedWorldTime=null
                    val reason = relayFailureMessage(error)
                    android.util.Log.w("AvelisMC", reason)
                    ui.post {
                        if (generation == epoch && running) {
                            pauseControl()
                            visionAllowed = false
                            worldAllowed = false
                            visionReady = false
                            visionAck = null
                            captureId = null
                            hud?.state("RECONNECT",true,reason + "; reconnect to arm")
                        }
                    }
                    delay = minOf(delay * 2,8000L)
                }
                try { Thread.sleep(delay) } catch (_: InterruptedException) { break }
            }
        },"AvelisMC-relay").apply { isDaemon = true; start() }
    }
    private fun canSee(): Boolean = running && visionAllowed && activity.hasWindowFocus() &&
        !activity.isFinishing && !activity.isDestroyed && !activity.isTextWidgetActive() &&
        !PreloaderInput.isPauseMenuOpen() && ((PreloaderInput.isHudScreenOpen() && !PreloaderInput.isShowingMenu()) || guiMenu())

    private fun guiBase(): Boolean = running && armed && guiAllowed && visionAllowed && activity.hasWindowFocus() &&
        !activity.isFinishing && !activity.isDestroyed && !activity.isTextWidgetActive() &&
        !PreloaderInput.isPauseMenuOpen() && PojavControls.isEnabled() &&
        SystemClock.elapsedRealtime()-lastRelayResponse<=2500L
    private fun guiMenu(): Boolean = guiBase() && guiSession!=null && SystemClock.elapsedRealtime()<guiUntil &&
        !PreloaderInput.isHudScreenOpen() && PreloaderInput.isShowingMenu()
    private fun updateGuiMode() {
        if(!guiBase() || (guiSession!=null && SystemClock.elapsedRealtime()>=guiUntil)){
            clearGui();guiMode="blocked";return
        }
        guiMode=when {
            guiMenu() -> "menu"
            PreloaderInput.isHudScreenOpen() && !PreloaderInput.isShowingMenu() -> "hud"
            guiPending!=null && guiSession!=null -> "hud"
            else -> "blocked"
        }
        if(guiMode=="blocked")clearGui()
    }
    private fun releaseGuiInput(){
        guiButton?.let { try { activity.pojavSendMouseButton(it,false) } catch (_:Exception){} catch (_:LinkageError){} }
        guiKey?.let { try { activity.pojavSendKey(it,false) } catch (_:Exception){} catch (_:LinkageError){} }
        guiButton=null;guiKey=null
    }
    private fun clearGui(){releaseGuiInput();guiSession=null;guiPending=null;guiTicket=null;guiUntil=0L}
    private fun executeGui(action:JSONObject,lease:JSONObject){
        val id=action.optString("id");val session=action.optString("sessionId");val type=action.optString("type")
        if(id.isBlank()||session.isBlank()||guiPending!=null||guiAck?.optString("id")==id)return
        fun reject(msg:String){clearGui();guiAck=result(id,false,msg)}
        if(!guiBase()||session!=lease.optString("id")){reject("GUI permission unavailable");return}
        val opening=type=="inventory"||type=="interact"
        if(opening){
            if(guiSession!=null||!PreloaderInput.isHudScreenOpen()||PreloaderInput.isShowingMenu()||held!=null||continuousId!=null||actionSequence.active){reject("Gameplay not idle");return}
            guiSession=session;guiUntil=SystemClock.elapsedRealtime()+lease.optLong("remainingMs").coerceIn(0L,120000L)
        }else if(guiSession!=session||!guiMenu()){reject("GUI closed");return}
        guiPending=id
        try{
            check(PojavControlsMod.initialize())
            when(type){
                "inventory" -> {guiKey=69;activity.pojavSendKey(69,true)}
                "interact" -> {guiButton=MotionEvent.BUTTON_SECONDARY;activity.pojavSendMouseButton(MotionEvent.BUTTON_SECONDARY,true)}
                "close" -> {guiKey=27;activity.pojavSendKey(27,true)}
                "tap" -> {
                    val x=action.optDouble("x",Double.NaN);val y=action.optDouble("y",Double.NaN)
                    check(x.isFinite()&&y.isFinite()&&x>=0&&x<1&&y>=0&&y<1)
                    check(guiTicket==action.optString("captureId")&&SystemClock.elapsedRealtime()-guiTicketAt<=12000L)
                    guiTicket=null
                    val surface=gameSurface(activity.window.decorView)?:error("No game surface")
                    val loc=IntArray(2);val decor=IntArray(2)
                    surface.getLocationInWindow(loc);activity.window.decorView.getLocationInWindow(decor)
                    activity.pojavSendPointer((loc[0]-decor[0]+x*surface.width).toFloat(),(loc[1]-decor[1]+y*surface.height).toFloat())
                    guiButton=MotionEvent.BUTTON_PRIMARY;activity.pojavSendMouseButton(MotionEvent.BUTTON_PRIMARY,true)
                }
                else -> error("Unknown action")
            }
            ui.postDelayed({
                if(guiPending==id){releaseGuiInput();ui.postDelayed({
                    if(guiPending==id){
                        updateGuiMode()
                        val ok=guiBase() && (if(type=="close")guiMode=="hud" else guiMode=="menu")
                        guiPending=null;guiAck=result(id,ok,if(ok)"Input dispatched; verify result" else "Expected screen not observed")
                        if(!ok||type=="close")clearGui()
                    }
                },350L)}
            },100L)
        }catch(_:Exception){reject("GUI input failed")}catch(_:LinkageError){reject("Native input unavailable")}
    }

    private fun gameSurface(view: View): SurfaceView? {
        if (view is SurfaceView && view.isShown && view.holder.surface.isValid && view.width > 0 && view.height > 0) return view
        if (view is ViewGroup) {
            var best: SurfaceView? = null
            for (i in 0 until view.childCount) {
                val next = gameSurface(view.getChildAt(i)) ?: continue
                if (best == null || next.width.toLong() * next.height > best.width.toLong() * best.height) best = next
            }
            return best
        }
        return null
    }

    private fun capture(epoch: Int, id: String, scope: String) {
        if (id.isBlank() || id == captureId || epoch != generation) return
        if (!canSee() || (scope=="gui")!=guiMenu()) { visionAck = result(id, false, "Vision unavailable"); return }
        if (captureId != null) { visionAck = result(id, false, "Capture busy"); return }
        val surface = gameSurface(activity.window.decorView)
        if (surface == null) { visionAck = result(id, false, "Game surface unavailable"); return }
        val scale = minOf(1.0, 960.0 / maxOf(surface.width, surface.height),
            kotlin.math.sqrt(518400.0 / (surface.width.toDouble() * surface.height)))
        val width = (surface.width * scale).toInt().coerceAtLeast(1)
        val height = (surface.height * scale).toInt().coerceAtLeast(1)
        val bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
        captureId = id
        try {
            PixelCopy.request(surface, bitmap, { status ->
                if (status != PixelCopy.SUCCESS || epoch != generation || captureId != id || !canSee()) {
                    bitmap.recycle()
                    if (captureId == id && epoch == generation) {
                        captureId = null
                        if (canSee()) visionAck = result(id, false, "PixelCopy failed: " + status)
                    }
                } else {
                    try {
                        imageWorker.execute {
                            val data = try {
                                val out = ByteArrayOutputStream()
                                if (bitmap.compress(Bitmap.CompressFormat.JPEG, 68, out) && out.size() <= 262144)
                                    Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP) else null
                            } catch (_: Exception) { null }
                            finally { bitmap.recycle() }
                            ui.post {
                                if (epoch == generation && captureId == id) {
                                    captureId = null
                                    if (canSee() && (scope=="gui")==guiMenu()) {
                                        visionAck = if(data==null)result(id,false,"JPEG encoding failed")
                                            else result(id,true,"Game surface captured").put("data",data).put("width",width).put("height",height)
                                        if(data!=null&&scope=="gui"){guiTicket=id;guiTicketAt=SystemClock.elapsedRealtime()}
                                    }
                                }
                            }
                        }
                    } catch (_: java.util.concurrent.RejectedExecutionException) {
                        bitmap.recycle()
                        captureId = null
                    }
                }
            }, ui)
        } catch (_: Exception) {
            bitmap.recycle(); captureId = null; visionAck = result(id, false, "Surface capture failed")
        }
    }

    private fun canControl(): Boolean = running && armed && activity.hasWindowFocus() &&
        !activity.isFinishing && !activity.isDestroyed && !activity.isTextWidgetActive() && PreloaderInput.isHudScreenOpen() &&
        !PreloaderInput.isShowingMenu() && !PreloaderInput.isPauseMenuOpen()
    private fun movementCode(name: String): Int? = when (name) {
        "forward" -> KeyEvent.KEYCODE_W
        "back" -> KeyEvent.KEYCODE_S
        "left" -> KeyEvent.KEYCODE_A
        "right" -> KeyEvent.KEYCODE_D
        "jump" -> KeyEvent.KEYCODE_SPACE
        "sprint" -> KeyEvent.KEYCODE_CTRL_LEFT
        "sneak" -> KeyEvent.KEYCODE_SHIFT_LEFT
        else -> null
    }

    private fun sendContinuousKey(code: Int, down: Boolean) {
        if (nativeContinuous) {
            val bedrock = org.levimc.pojavcontrols.KeyMapper.toBedrock(
                org.levimc.pojavcontrols.KeyMapper.fromAndroidKeyCode(code))
            check(bedrock != 0)
            activity.pojavSendKey(bedrock, down)
        } else {
            sendKey(code, down)
        }
    }

    private fun clearContinuous() {
        continuousKeys.toList().asReversed().forEach { code ->
            try { sendContinuousKey(code, false) } catch (_: Exception) {} catch (_: LinkageError) {}
        }
        continuousKeys.clear()
        continuousId = null
        continuousDeadline = 0L
        continuousAck = null
        nativeContinuous = false
    }

    private fun applyContinuous(move: JSONObject?) {
        if (move == null) { clearContinuous(); return }
        val id = move.optString("id")
        if (!canControl() || guiSession!=null || actionSequence.active || held != null || id.isBlank()) {
            clearContinuous()
            remoteAck = result(id, false, "Local game not ready")
            return
        }
        val lease = move.optLong("leaseRemainingMs", 0L).coerceIn(0L, 60000L)
        if (lease <= 0 || SystemClock.elapsedRealtime() - lastRelayResponse > 2500L) {
            clearContinuous()
            remoteAck = result(id, false, "Movement lease or connection expired")
            return
        }
        continuousDeadline = lastRelayResponse + lease
        if (continuousId == id) { remoteAck = continuousAck; return }
        val keys = move.optJSONArray("keys")
        val target = linkedSetOf<Int>()
        if (keys == null || keys.length() > 7) {
            clearContinuous(); remoteAck = result(id, false, "Invalid keys"); return
        }
        for (i in 0 until keys.length()) {
            val code = movementCode(keys.optString(i))
            if (code == null || !target.add(code)) {
                clearContinuous(); remoteAck = result(id, false, "Invalid key"); return
            }
        }
        val look = move.optJSONObject("look")
        try {
            val useNative = PojavControls.isEnabled() && PojavControlsMod.initialize()
            if (look != null && !useNative) {
                clearContinuous()
                remoteAck = result(id, false, "Camera needs enabled Pojav Controls")
                return
            }
            if (continuousKeys.isNotEmpty() && nativeContinuous != useNative) {
                clearContinuous()
                continuousDeadline = lastRelayResponse + lease
            }
            nativeContinuous = useNative
            heldSince = SystemClock.uptimeMillis()
            for (code in continuousKeys.toList().asReversed()) {
                if (code !in target) {
                    sendContinuousKey(code, false)
                    continuousKeys.remove(code)
                }
            }
            for (code in target) {
                if (continuousKeys.add(code)) sendContinuousKey(code, true)
            }
            if (look != null) {
                val dx = look.optDouble("dx", Double.NaN)
                val dy = look.optDouble("dy", Double.NaN)
                check(dx.isFinite() && dy.isFinite() && kotlin.math.abs(dx) <= 1200 && kotlin.math.abs(dy) <= 1200)
                activity.pojavSendLookDelta(dx.toFloat(), dy.toFloat())
            }
            continuousId = id
            continuousAck = result(id, true, "Held input dispatched; world position not verified")
            remoteAck = continuousAck
        } catch (_: Exception) {
            clearContinuous(); remoteAck = result(id, false, "Continuous input failed")
        } catch (_: LinkageError) {
            clearContinuous(); remoteAck = result(id, false, "Native input unsupported")
        }
    }

    private fun execute(epoch: Int, action: JSONObject, future: CompletableFuture<JSONObject>) {
        if (future.isCancelled) return
        val id = action.optString("id")
        val code = when (action.optString("direction")) {
            "forward" -> KeyEvent.KEYCODE_W; "back" -> KeyEvent.KEYCODE_S
            "left" -> KeyEvent.KEYCODE_A; "right" -> KeyEvent.KEYCODE_D
            "jump" -> KeyEvent.KEYCODE_SPACE; else -> null
        }
        val duration = action.optInt("durationMs",0)
        if (epoch != generation || !canControl() || guiSession!=null || actionSequence.active || SystemClock.elapsedRealtime()-lastRelayResponse>2000L || held != null || continuousId != null || code == null || duration !in 80..800) {
            future.complete(result(id,false,"Local game not ready or invalid input")); return
        }
        currentAction = id; completion = future; held = code; heldSince = SystemClock.uptimeMillis()
        try {
            sendKey(code,true)
            hud?.state("AI ACTIVE",true,action.optString("client").take(24)+" · "+action.optString("direction"))
            ui.postDelayed({ if (completion === future) release(true,"Input dispatched; world position not verified") },duration.toLong())
        } catch (_: Exception) { release(false,"Input dispatch failed") } catch (_:LinkageError){release(false,"Native input unavailable")}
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
        try { held?.let { sendKey(it,false) } } catch (_: Exception) { success = false } catch (_:LinkageError){success=false}
        held = null
        completion?.complete(result(currentAction.orEmpty(),success,if (success) message else "Input stopped or failed"))
        completion = null; currentAction = null
    }
    fun pauseControl() {
        armed = false; ready = false; sequenceReady = false
        clearGui();guiMode="blocked"
        actionSequence.cancel("Manual takeover")
        release(false,"Manual takeover")
        clearContinuous()
        remoteAck = null
        if (running) hud?.state("MANUAL",true,"Local control")
    }
    fun stop() {
        ++generation
        running = false; armed = false; ready = false; sequenceReady = false
        actionSequence.reset()
        clearGui();guiAllowed=false;guiMode="blocked";guiAck=null
        sequenceAck = null
        visionAllowed = false; worldAllowed = false; visionReady = false; visionAck = null; captureId = null; observation = null
        ui.removeCallbacks(heartbeat)
        release(false,"Disconnected")
        clearContinuous()
        remoteAck = null
        loop?.interrupt(); loop = null
        http.dispatcher.cancelAll()
        dashboardRequested=false
        hud?.state("OFFLINE",false)
    }
    fun dispose() {
        dialog?.dismiss()
        stop()
        imageWorker.shutdown()
        hud?.dispose()
        hud = null
    }
}
