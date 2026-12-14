package org.levimc.launcher.core.minecraft

import android.content.Context
import android.util.AtomicFile
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.nio.file.Files

/** Only an explicit local world may be selected. Never edit global resources or server packs. */
object AvelisXrayPack {
    const val PACK_ID = "934a8847-a89d-4bba-9f97-7c90f2ec7640"
    private const val PREFS = "avelismc_xray_pending"
    private const val PACK_DIR = "avelismc_xray"

    data class LocalWorld(val path: String, val name: String, val enabled: Boolean, val pending: Boolean?)

    private fun prefs(context: Context) = context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    private fun worldDirs(gameData: File): List<File> {
        val parent = File(gameData, "minecraftWorlds")
        if (!parent.isDirectory || Files.isSymbolicLink(parent.toPath())) return emptyList()
        val root = parent.canonicalFile
        return parent.listFiles()?.filter {
            it.isDirectory && !Files.isSymbolicLink(it.toPath()) &&
                it.canonicalFile.parentFile == root && File(it, "level.dat").isFile
        }.orEmpty()
    }
    private fun packFile(world: File): File {
        val file = File(world, "world_resource_packs.json")
        require(!Files.isSymbolicLink(file.toPath())) { "Resource pack file is a symbolic link" }
        return file
    }
    private fun current(world: File): JSONArray {
        val file = packFile(world)
        if (!file.exists()) return JSONArray()
        require(file.isFile && file.length() <= 1024 * 1024) { "Invalid resource pack file" }
        return JSONArray(file.readText(Charsets.UTF_8))
    }
    private fun ours(value: JSONObject?) = value?.optString("pack_id")?.equals(PACK_ID, ignoreCase = true) == true
    private fun enabled(packs: JSONArray): Boolean = (0 until packs.length()).any { ours(packs.optJSONObject(it)) }

    @JvmStatic fun list(context: Context, roots: Array<File>): List<LocalWorld> =
        roots.flatMap { worldDirs(File(it, "games/com.mojang")) }.distinctBy { it.canonicalPath }.mapNotNull { world ->
            runCatching {
                val path = world.canonicalPath
                val label = File(world, "levelname.txt").takeIf { it.isFile && it.length() < 8192 && !Files.isSymbolicLink(it.toPath()) }
                    ?.readText()?.trim()?.take(100)?.takeIf { it.isNotEmpty() } ?: world.name
                val p = prefs(context)
                LocalWorld(path, label, enabled(current(world)), if (p.contains(path)) p.getBoolean(path, false) else null)
            }.getOrNull()
        }.sortedBy { it.name.lowercase() }

    @JvmStatic fun schedule(context: Context, roots: Array<File>, path: String, enable: Boolean): Boolean {
        if (list(context, roots).none { it.path == path }) return false
        return prefs(context).edit().putBoolean(path, enable).commit()
    }

    private fun write(file: File, bytes: ByteArray) {
        val atomic = AtomicFile(file)
        val stream = atomic.startWrite()
        try { stream.write(bytes); atomic.finishWrite(stream) }
        catch (error: Exception) { atomic.failWrite(stream); throw error }
    }

    fun install(context: Context, gameData: File) {
        val parent = File(gameData, "resource_packs")
        require(!Files.isSymbolicLink(parent.toPath()))
        val dir = File(parent, PACK_DIR)
        require(!Files.isSymbolicLink(dir.toPath()))
        if (!dir.isDirectory && !dir.mkdirs()) error("Cannot create X-Ray pack directory")
        for (name in listOf("manifest.json", "blocks.json")) {
            val target = File(dir, name)
            require(!Files.isSymbolicLink(target.toPath()))
            val bytes = context.assets.open("avelismc_xray/$name").use { it.readBytes() }
            if (!target.isFile || !target.readBytes().contentEquals(bytes)) write(target, bytes)
        }
    }

    /** Called before entering Minecraft. Preserve the existing pack stack and all non-owned entries. */
    fun applyPending(context: Context, gameData: File) {
        val p = prefs(context)
        for (world in worldDirs(gameData)) {
            val path = world.canonicalPath
            if (!p.contains(path)) continue
            val want = p.getBoolean(path, false)
            val previous = current(world)
            val next = JSONArray()
            if (want) next.put(JSONObject().put("pack_id", PACK_ID).put("version", JSONArray(listOf(1, 0, 0))))
            for (i in 0 until previous.length()) {
                val entry = previous.get(i)
                require(entry is JSONObject) { "Invalid resource pack entry" }
                if (!ours(entry)) next.put(entry)
            }
            if (want || enabled(previous)) write(packFile(world), next.toString(2).toByteArray(Charsets.UTF_8))
            p.edit().remove(path).commit()
        }
    }
}
