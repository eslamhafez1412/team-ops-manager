package io.github.eslamhafez1412.teamops.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import io.github.eslamhafez1412.teamops.ui.screens.AboutScreen
import io.github.eslamhafez1412.teamops.ui.screens.AgentsScreen
import io.github.eslamhafez1412.teamops.ui.screens.AuditScreen
import io.github.eslamhafez1412.teamops.ui.screens.DepartmentsScreen
import io.github.eslamhafez1412.teamops.ui.screens.LoginScreen
import io.github.eslamhafez1412.teamops.ui.screens.DirectoryScreen
import io.github.eslamhafez1412.teamops.ui.screens.OverviewScreen
import io.github.eslamhafez1412.teamops.ui.screens.TaskDetailScreen
import io.github.eslamhafez1412.teamops.ui.screens.TasksScreen
import kotlinx.coroutines.delay
import io.github.eslamhafez1412.teamops.ui.vm.pendingApprovals

/**
 * The one shell for every screen: header, tabs, and exactly ONE vertical scroll
 * container. Screens never add their own scroll container; a second one nested
 * here throws "Vertically scrollable component was measured with an infinity
 * maximum height constraints" on a real device.
 */
@Composable
fun AppShell(state: AppState) {
    val taskState by state.tasksVm.state.collectAsState()
    val authState by state.authVm.state.collectAsState()
    val agentState by state.agentsVm.state.collectAsState()
    val c = LocalEgColors.current

    Column(Modifier.fillMaxSize()) {
        if (state.route != Route.Login) {
            AppHeader(
                theme = state.theme,
                onTheme = { state.chooseTheme(it) },
                onAvatar = { state.route = Route.About },
                onBell = { state.route = Route.Audit },
                bellCount = taskState.pendingApprovals().size,
                onLogout = { state.signOut() }
            )
            TabsRow(state.tabId()) { state.open(it) }
        }

        Column(
            Modifier
                .weight(1f)
                .fillMaxWidth()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 14.dp)
        ) {
            Spacer(Modifier.height(10.dp))
            val banner = taskState.notice ?: authState.notice ?: agentState.notice
            if (banner != null) {
                LaunchedEffect(banner) {
                    delay(4000)
                    state.showNotice(null)
                }
                Box(
                    Modifier
                        .fillMaxWidth()
                        .padding(bottom = 8.dp)
                        .background(c.card2)
                        .padding(12.dp)
                ) {
                    Text(banner, color = c.ink, fontSize = 12.5.sp, lineHeight = 19.sp)
                }
            }
            when (val route = state.route) {
                Route.Login -> LoginScreen(state)
                Route.Overview -> OverviewScreen(state)
                Route.Tasks -> TasksScreen(state)
                is Route.TaskDetail -> TaskDetailScreen(state, route.taskId)
                Route.Directory -> DirectoryScreen(state)
                Route.Agents -> AgentsScreen(state)
                Route.Departments -> DepartmentsScreen(state)
                Route.Audit -> AuditScreen(state)
                Route.About -> AboutScreen(state)
            }
            Spacer(Modifier.height(8.dp))
            if (state.route != Route.Login) Footer()
        }
    }

}
