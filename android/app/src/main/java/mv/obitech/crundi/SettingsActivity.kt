package mv.obitech.crundi

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.ui.Modifier
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsTheme

/** This phone ([PhoneSettings]) on its own, where no server's Settings are open around it. */
class SettingsActivity : ComponentActivity() {
    private val permission: androidx.activity.result.ActivityResultLauncher<String> = registerForActivityResult(ActivityResultContracts.RequestPermission()) { page.draw() }
    private val page: PhoneSettings by lazy { PhoneSettings(this, { permission.launch(it) }, { finish() }) }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        setContent { DsTheme { Box(Modifier.fillMaxSize().background(DsColors.Bg0).safeDrawingPadding()) { PhoneSettingsPage(page) { finish() } } } }
    }
}
