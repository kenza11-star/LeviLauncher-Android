package org.levimc.launcher.core.minecraft

import android.os.Handler
import android.os.SystemClock
import android.view.MotionEvent
import org.json.JSONArray
import org.json.JSONObject
import org.levimc.launcher.core.mods.inbuilt.nativemod.PojavControlsMod

/** Main-thread-only, one plan at a time. Inputs are always released on cancellation. */
internal class AvelisActionSequence(
    private val activity: MinecraftActivity,
    private val ui: Handler,
    private val permitted: () -> Boolean,
    private val report: (String, Boolean, Int, String) -> Unit
) {
    private var id: String? = null
    private var lastId: String? = null
    private var steps: JSONArray? = null
    private var index = 0
    private var deadline = 0L
    private var epoch = 0
    private var next: Runnable? = null
    private val keys = linkedSetOf<Int>()
    private val buttons = linkedSetOf<Int>()
    var progress = ""
        private set
    val active: Boolean get() = id != null

    fun update(payload: JSONObject?) {
        if (payload == null) { cancel("Gateway stopped plan"); lastId = null; return }
        val incoming = payload.optString("id")
        if (incoming.isBlank() || incoming == lastId) return
        if (id == incoming) return
        cancel("Plan replaced")
        val list = payload.optJSONArray("steps")
        val remaining = payload.optLong("remainingMs",0L).coerceIn(0L,70000L)
        if (!permitted() || list == null || list.length() !in 1..32 || remaining == 0L) {
            lastId = incoming; report(incoming,false,0,"Local input unavailable"); return
        }
        try {
            if (!PojavControlsMod.initialize()) {
                lastId = incoming; report(incoming,false,0,"Native input unavailable"); return
            }
        } catch (_: LinkageError) {
            lastId = incoming; report(incoming,false,0,"Native input unavailable"); return
        }
        id = incoming; lastId = incoming; steps = list; index = 0
        deadline = SystemClock.elapsedRealtime() + remaining
        epoch++
        runStep()
    }

    fun watchdog() {
        if (active && (!permitted() || SystemClock.elapsedRealtime() >= deadline))
            cancel("Focus, connection or control expired")
    }

    private fun keyCode(name: String): Int = when(name) {
        "forward" -> 87; "back" -> 83; "left" -> 65; "right" -> 68
        "jump" -> 32; "sprint" -> 17; "sneak" -> 16
        else -> 0
    }
    private fun press(code: Int) {
        check(code != 0)
        if(keys.add(code)) activity.pojavSendKey(code,true)
    }
    private fun mouse(button: Int) {
        if(buttons.add(button)) activity.pojavSendMouseButton(button,true)
    }
    private fun releaseInputs() {
        buttons.forEach { try { activity.pojavSendMouseButton(it,false) } catch (_: Exception) {} catch (_: LinkageError) {} }
        keys.toList().asReversed().forEach { try { activity.pojavSendKey(it,false) } catch (_: Exception) {} catch (_: LinkageError) {} }
        buttons.clear(); keys.clear()
    }
    private fun runStep() {
        val list = steps ?: return
        if (!permitted() || SystemClock.elapsedRealtime() >= deadline) { cancel("Control unavailable"); return }
        if (index >= list.length()) { finish(true,"All input steps dispatched; gameplay results unverified"); return }
        val step = list.optJSONObject(index) ?: run { cancel("Invalid step"); return }
        val type = step.optString("type")
        progress = "${index+1}/${list.length()} $type"
        try {
            var duration = 100L
            when(type) {
                "hotbar" -> { val slot = step.optInt("slot"); check(slot in 1..9); press(48+slot) }
                "look" -> {
                    val dx = step.optDouble("dx",Double.NaN); val dy = step.optDouble("dy",Double.NaN)
                    check(dx.isFinite() && dy.isFinite() && kotlin.math.abs(dx)<=1200 && kotlin.math.abs(dy)<=1200)
                    activity.pojavSendLookDelta(dx.toFloat(),dy.toFloat())
                }
                "move","mine","use","wait" -> {
                    duration = step.optLong("durationMs"); check(duration in 50L..10000L)
                    when(type) {
                        "mine" -> mouse(MotionEvent.BUTTON_PRIMARY)
                        "use" -> mouse(MotionEvent.BUTTON_SECONDARY)
                        "move" -> {
                            val names = step.optJSONArray("keys") ?: error("Missing keys")
                            check(names.length() in 1..7)
                            val namesSet = (0 until names.length()).map { names.optString(it) }.toSet()
                            check(namesSet.size == names.length() && listOf("forward" to "back","left" to "right","sprint" to "sneak").none { it.first in namesSet && it.second in namesSet })
                            namesSet.forEach { press(keyCode(it)) }
                        }
                    }
                }
                else -> error("Unsupported step")
            }
            val current = epoch
            val callback = Runnable {
                if (epoch == current && active) {
                    releaseInputs()
                    if (!permitted() || SystemClock.elapsedRealtime() >= deadline) cancel("Control interrupted")
                    else { index++; runStep() }
                }
            }
            next = callback; ui.postDelayed(callback,duration)
        } catch (_: Exception) { cancel("Input dispatch failed") }
        catch (_: LinkageError) { cancel("Native input unavailable") }
    }

    private fun finish(ok: Boolean, message: String) {
        val previous = id
        epoch++; next?.let(ui::removeCallbacks); next = null
        releaseInputs(); id = null; steps = null; progress = ""
        if (previous != null) report(previous,ok,index,message)
    }
    fun cancel(message: String) { if (active) finish(false,message) }
    fun reset() { cancel("Disconnected"); lastId = null }
}
