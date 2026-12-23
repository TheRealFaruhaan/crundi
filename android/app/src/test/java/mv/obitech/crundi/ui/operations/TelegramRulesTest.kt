package mv.obitech.crundi.ui.operations

import mv.obitech.crundi.api.TelegramBot
import mv.obitech.crundi.api.model.ServerSettings
import mv.obitech.crundi.api.model.TelegramChannel
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** Where Telegram is edited, and how its state is said. */
class TelegramRulesTest {
    @Test fun configurationKeepsTheTelegramFieldsOnlyOnAnOlderServer() {
        val older = ConfigState(Load.Ready(ServerSettings()))
        assertTrue(older.fields.any { it.key == "TELEGRAM_BOT_TOKEN" })
        assertTrue(older.fields.any { it.key == CHAT_ID })
        val newer = older.copy(telegramElsewhere = true)
        assertFalse(newer.fields.any { it.key in TELEGRAM_KEYS })
        assertEquals(listOf("PROJECTS_DIR", "WEB_PORT", "CLOUDFLARE_TUNNEL_TOKEN", "CLOUDFLARE_TUNNEL_URL", "DATA_DIR"), newer.fields.map { it.key })
    }

    @Test fun theSignInRowSaysWhereTheBotIs() {
        assertEquals("Not set up", SignInRules.telegramStatus(TelegramBot()))
        assertEquals("Saved. Restart Crundi to start the bot, then turn it on.", SignInRules.telegramStatus(TelegramBot(tokenSet = true, restartRequired = true)))
        assertEquals("Bot @crundi_bot is connected, for @me", SignInRules.telegramStatus(TelegramBot(tokenSet = true, status = "connected", botUsername = "crundi_bot", allowedUsername = "me")))
        assertTrue(SignInRules.telegramStatus(TelegramBot(tokenSet = true, status = "offline")).startsWith("The bot is offline"))
    }

    @Test fun theChannelSaysHowTheBotIs() {
        assertEquals("Not set up", telegramBotState(TelegramChannel()))
        assertEquals("Saved, waiting for a restart", telegramBotState(TelegramChannel(tokenSet = true, restartRequired = true)))
        assertEquals("Connected as @crundi_bot", telegramBotState(TelegramChannel(botStatus = "connected", tokenSet = true, botUsername = "crundi_bot")))
        assertEquals("Offline", telegramBotState(TelegramChannel(botStatus = "offline", tokenSet = true)))
    }
}
