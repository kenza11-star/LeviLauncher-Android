package org.levimc.launcher.core.minecraft

import org.junit.Assert.*
import org.junit.Test

class AvelisConnectionPolicyTest {
    @Test fun normalizesOnlySupportedHttpsRoutes() {
        val origin = AvelisConnectionPolicy.DEFAULT_ORIGIN
        for (url in listOf(origin, "$origin/", "$origin/mcp", "$origin/device/poll/")) assertEquals(origin, AvelisConnectionPolicy.origin(url))
        for (url in listOf("http://example.com", "https://user@example.com", "$origin/mcp?token=x", "$origin/mcp#fragment", "$origin/other")) assertNull(AvelisConnectionPolicy.origin(url))
    }
    @Test fun savedTokenNeverFollowsChangedOrigin() {
        val token = "x".repeat(32)
        assertEquals(token, AvelisConnectionPolicy.tokenFor("https://a.example", "", "https://a.example", token))
        assertNull(AvelisConnectionPolicy.tokenFor("https://b.example", "", "https://a.example", token))
        assertEquals(token, AvelisConnectionPolicy.tokenFor("https://b.example", token, "https://a.example", "y".repeat(32)))
        assertNull(AvelisConnectionPolicy.tokenFor("https://a.example", "short", null, null))
        assertNull(AvelisConnectionPolicy.tokenFor("https://a.example", "x".repeat(32) + "\n", null, null)?.takeIf { it.contains('\n') })
    }
    @Test fun transientRetriesRemainBelowHeartbeatExpiry() {
        assertEquals(700L, AvelisConnectionPolicy.retryDelay(350L, false))
        assertEquals(2000L, AvelisConnectionPolicy.retryDelay(8000L, false))
        assertEquals(8000L, AvelisConnectionPolicy.retryDelay(350L, true))
    }
}
