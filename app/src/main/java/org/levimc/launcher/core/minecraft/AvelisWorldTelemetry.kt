package org.levimc.launcher.core.minecraft

import android.content.Context
import org.json.JSONObject
import java.io.File
import java.io.RandomAccessFile

/** Read only marked frames from the current profile's content log. No raw log leaves the device. */
internal class AvelisWorldTelemetry(private val roots: List<File>) {
    private var last: JSONObject? = null
    private var lastScan = 0L
    private val started = System.currentTimeMillis()
    private val stamps=mutableMapOf<String,Pair<Long,Long>>()
    fun read(): JSONObject? {
        val now = System.currentTimeMillis()
        if (now-lastScan >= 700L) {
            lastScan = now
            val dirs = roots.flatMap { listOf(File(it,"games/com.mojang/logs"), File(it,"games/com.mojang/logging")) }
            val files = dirs.flatMap { dir -> dir.listFiles()?.filter { it.isFile && !java.nio.file.Files.isSymbolicLink(it.toPath()) && it.name.endsWith(".log",true) } ?: emptyList() }
                .sortedByDescending { it.lastModified() }.take(3)
            stamps.keys.retainAll(files.map { it.absolutePath }.toSet())
            for (file in files) {
                val stamp=file.length() to file.lastModified()
                if(stamps[file.absolutePath]==stamp)continue
                try {
                    RandomAccessFile(file,"r").use { input ->
                        val length = input.length()
                        val count = minOf(length,32768L).toInt()
                        val bytes = ByteArray(count)
                        input.seek(length-count)
                        input.readFully(bytes)
                        for (line in String(bytes,Charsets.UTF_8).lineSequence().toList().asReversed()) {
                            val mark = line.indexOf("AVELIS_WORLD_V1:")
                            if (mark < 0) continue
                            val raw = line.substring(mark+"AVELIS_WORLD_V1:".length).trim()
                            if (raw.length > 8192) continue
                            val obj = runCatching { JSONObject(raw) }.getOrNull() ?: continue
                            val t = obj.optLong("t")
                            if (obj.optInt("v")==1 && t>=started && now-t in -1000L..3500L && t>=(last?.optLong("t") ?: 0L)) last=obj
                        }
                    }
                    stamps[file.absolutePath]=stamp
                } catch (_: Exception) {}
            }
        }
        val frame=last ?: return null
        return if(now-frame.optLong("t") in -1000L..3500L) frame else null
    }
    companion object {
        /** Install only this dedicated pack directory, not world activation or settings. */
        fun install(context: Context, root: File) {
            val dest=File(root,"behavior_packs/avelismc_telemetry")
            val assets=listOf("manifest.json","scripts/main.js")
            for (name in assets) {
                val target=File(dest,name)
                target.parentFile?.mkdirs()
                val bytes=context.assets.open("avelismc_telemetry/"+name).use { it.readBytes() }
                if(target.isFile && target.readBytes().contentEquals(bytes)) continue
                val tmp=File(target.parentFile,target.name+".tmp")
                tmp.writeBytes(bytes)
                java.nio.file.Files.move(tmp.toPath(),target.toPath(),java.nio.file.StandardCopyOption.REPLACE_EXISTING)
            }
        }
    }
}
