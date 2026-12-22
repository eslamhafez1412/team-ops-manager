package io.github.eslamhafez1412.teamops
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.background

import android.content.Intent
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.lifecycle.DefaultLifecycleObserver
import androidx.lifecycle.LifecycleOwner
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import io.github.eslamhafez1412.teamops.ui.AppShell
import io.github.eslamhafez1412.teamops.ui.AppState
import io.github.eslamhafez1412.teamops.ui.AppTheme
import io.github.eslamhafez1412.teamops.ui.LocalEgColors

class MainActivity : ComponentActivity() {

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        CrashLog.install(applicationContext)
        val state = AppState(applicationContext)
        // The update check follows the foreground: a cold start and every return to the
        // app, not just the first composition of the shell.
        lifecycle.addObserver(object : DefaultLifecycleObserver {
            override fun onResume(owner: LifecycleOwner) {
                state.checkForUpdate(manual = false)
            }
        })
        setContent {
            AppTheme(state.theme) {
                CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Rtl) {
                    Box(Modifier.fillMaxSize().background(LocalEgColors.current.ground)) {
                        var crash by remember { mutableStateOf(CrashLog.read(applicationContext)) }
                        val report = crash
                        if (report != null) {
                            CrashScreen(report) {
                                CrashLog.clear(applicationContext)
                                crash = null
                            }
                        } else {
                            AppShell(state)
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun CrashScreen(report: String, onDismiss: () -> Unit) {
    val c = LocalEgColors.current
    Column(
        Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(18.dp)
    ) {
        Text("التطبيق قفل في المرة اللي فاتت", color = c.ink, fontSize = 18.sp)
        Spacer(Modifier.height(6.dp))
        Text(
            "ده تقرير الخطأ زي ما هو. ابعته زي ما هو عشان نعرف السبب بالظبط.",
            color = c.ink2,
            fontSize = 12.sp
        )
        Spacer(Modifier.height(10.dp))
        SelectionContainer {
            Text(
                report,
                color = c.ink2,
                fontSize = 10.5.sp,
                fontFamily = FontFamily.Monospace
            )
        }
        Spacer(Modifier.height(14.dp))
        Box(
            Modifier
                .fillMaxWidth()
                .background(c.primaryBg)
                .padding(12.dp),
            contentAlignment = Alignment.Center
        ) {
            Text("مسح التقرير وكمّل", color = c.primaryFg, fontSize = 13.sp)
        }
        Spacer(Modifier.height(6.dp))
        TextButton(onClick = onDismiss) { Text("مسح التقرير وكمّل", color = c.accent, fontSize = 12.sp) }
    }
}
