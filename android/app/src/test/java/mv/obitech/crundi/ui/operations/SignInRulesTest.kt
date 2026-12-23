package mv.obitech.crundi.ui.operations

import mv.obitech.crundi.api.AuthConfig
import mv.obitech.crundi.api.OAuthConfigs
import mv.obitech.crundi.api.OAuthView
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** What the Sign-in page shows and allows; the Configuration page's Telegram rule; the inbox channel. */
class SignInRulesTest {
    @Test fun googleAndGitHubTurnOnOnlyAfterAPassedTest() {
        val untested = AuthConfig(telegram = true, oauth = OAuthConfigs(google = OAuthView(configured = true, verified = false)))
        assertFalse(SignInRules.canSwitch(untested, "google"))
        val tested = untested.copy(oauth = OAuthConfigs(google = OAuthView(configured = true, verified = true)))
        assertTrue(SignInRules.canSwitch(tested, "google"))
        assertFalse("not set up", SignInRules.canSwitch(tested, "github"))
        assertFalse("an older server has no OAuth", SignInRules.canSwitch(AuthConfig(telegram = true), "google"))
    }

    @Test fun aMethodThatIsOnCanAlwaysBeAskedToTurnOff() {
        // The server refuses the last one and says why; the page shows its words, so the switch stays movable.
        val onlyTelegram = AuthConfig(telegram = true, telegramAvailable = true)
        assertTrue(SignInRules.canSwitch(onlyTelegram, "telegram"))
        assertEquals(1, onlyTelegram.onCount)
        assertFalse(SignInRules.canSwitch(onlyTelegram, "password"))
        assertTrue(SignInRules.canSwitch(onlyTelegram.copy(passwordSet = true), "password"))
    }

    @Test fun whatAProviderSaysAboutItself() {
        assertEquals("Not set up", SignInRules.oauthStatus(OAuthView()))
        assertEquals("Saved. Test it to turn it on.", SignInRules.oauthStatus(OAuthView(configured = true)))
        assertEquals("For me@example.com", SignInRules.oauthStatus(OAuthView(configured = true, verified = true, verifiedAs = "me@example.com")))
        assertEquals("For me, held to that account even if it is renamed", SignInRules.oauthStatus(OAuthView(configured = true, verified = true, allowed = "me", idPinned = true)))
        assertTrue(SignInRules.isLocal("http://localhost:3000/api/auth/oauth/google/callback"))
        assertFalse(SignInRules.isLocal("https://dev.example.com/api/auth/oauth/google/callback"))
    }

    @Test fun telegramIsBothOrNeither() {
        assertNull(ConfigRules.telegramError(emptyMap()))
        assertNull(ConfigRules.telegramError(mapOf("TELEGRAM_BOT_TOKEN" to "1:a", "ALLOWED_USERNAME" to "me")))
        assertTrue(ConfigRules.telegramError(mapOf("TELEGRAM_BOT_TOKEN" to "1:a", "ALLOWED_USERNAME" to " ")) != null)
        assertTrue(ConfigRules.telegramError(mapOf("ALLOWED_USERNAME" to "me")) != null)
    }
}
