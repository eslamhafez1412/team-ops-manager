package io.github.eslamhafez1412.teamops.ui

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.util.LruCache
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest

/**
 * Member photos come from the office's own avatar route. The Manager never invents
 * one: when the office sends no photo version there is no link, and the card keeps
 * the member's initial.
 *
 * The link carries a short-lived signature, so it is different on every load. The
 * cache is therefore keyed by the member and the photo version the office sent, not
 * by the URL: a new version misses the cache and fetches the new photo, the same
 * version never hits the network twice. Bytes live on disk so a cold start shows
 * the photo without waiting for the network.
 */
/** One member's photo: where to fetch it and the cache key the office's version gives it. */
data class AvatarRef(val url: String?, val key: String)

object Avatars {
    private val memory = LruCache<String, Bitmap>(64)
    private var diskDir: File? = null

    fun init(context: Context) {
        val dir = File(context.cacheDir, "avatars")
        if (!dir.exists()) dir.mkdirs()
        diskDir = dir
    }

    /** The cache key: one member, one photo version. */
    fun key(memberId: String, version: String?): String =
        if (version.isNullOrBlank()) memberId else memberId + "@" + version

    /** What the cache already holds, for a first frame with no flicker. */
    fun cached(key: String?): Bitmap? {
        if (key.isNullOrBlank()) return null
        memory.get(key)?.let { return it }
        val file = diskFile(key) ?: return null
        if (!file.exists()) return null
        val bitmap = runCatching { BitmapFactory.decodeFile(file.absolutePath) }.getOrNull() ?: return null
        memory.put(key, bitmap)
        return bitmap
    }

    /** Test seam: put a decoded photo in the cache without touching the network. */
    fun seed(key: String, bitmap: Bitmap) {
        if (key.isNotBlank()) memory.put(key, bitmap)
    }

    suspend fun load(url: String, key: String): Bitmap? {
        cached(key)?.let { return it }
        return withContext(Dispatchers.IO) {
            try {
                val connection = (URL(url).openConnection() as HttpURLConnection).apply {
                    connectTimeout = 12_000
                    readTimeout = 12_000
                    instanceFollowRedirects = true
                }
                try {
                    if (connection.responseCode in 200..299) {
                        val bytes = connection.inputStream.use { it.readBytes() }
                        val bitmap = BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
                        if (bitmap != null) {
                            memory.put(key, bitmap)
                            writeToDisk(key, bytes)
                        }
                        bitmap
                    } else {
                        // 404 means the member has no photo: the card keeps the initial.
                        null
                    }
                } finally {
                    connection.disconnect()
                }
            } catch (error: Throwable) {
                null
            }
        }
    }

    private fun diskFile(key: String): File? {
        val dir = diskDir ?: return null
        val digest = MessageDigest.getInstance("SHA-256").digest(key.toByteArray())
        val name = digest.joinToString("") { "%02x".format(it) } + ".img"
        return File(dir, name)
    }

    private fun writeToDisk(key: String, bytes: ByteArray) {
        val file = diskFile(key) ?: return
        runCatching {
            val temp = File(file.absolutePath + ".tmp")
            temp.outputStream().use { it.write(bytes) }
            if (!temp.renameTo(file)) temp.delete()
        }
    }
}

@Composable
fun MemberAvatar(
    name: String,
    url: String?,
    cacheKey: String? = null,
    size: Dp = 40.dp,
    shape: Shape = CircleShape
) {
    val c = LocalEgColors.current
    val key = cacheKey ?: url
    var bitmap by remember(key) { mutableStateOf(Avatars.cached(key)) }
    LaunchedEffect(url, key) {
        if (bitmap == null && !url.isNullOrBlank()) bitmap = Avatars.load(url, key ?: url)
    }
    val image = bitmap
    Box(
        Modifier
            .size(size)
            .clip(shape)
            .background(c.avatarBg),
        contentAlignment = Alignment.Center
    ) {
        if (image != null) {
            Image(
                bitmap = image.asImageBitmap(),
                contentDescription = name,
                contentScale = ContentScale.Crop,
                modifier = Modifier
                    .size(size)
                    .clip(shape)
            )
        } else {
            Text(
                name.trim().take(1).ifBlank { "?" },
                color = c.avatarFg,
                fontSize = (size.value / 2.6f).sp,
                fontWeight = FontWeight.Bold
            )
        }
    }
}
