package io.github.eslamhafez1412.teamops.ui

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import io.github.eslamhafez1412.teamops.BuildConfig
import io.github.eslamhafez1412.teamops.R

val Radius = 18.dp

@Composable
fun AppCard(modifier: Modifier = Modifier, content: @Composable () -> Unit) {
    val c = LocalEgColors.current
    Column(
        modifier = modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(Radius))
            .background(c.card)
            .border(BorderStroke(1.dp, c.line), RoundedCornerShape(Radius))
            .padding(14.dp)
    ) { content() }
}

@Composable
fun Pill(text: String, fg: Color, bg: Color, modifier: Modifier = Modifier) {
    Row(
        modifier = modifier
            .clip(RoundedCornerShape(50))
            .background(bg)
            .padding(horizontal = 9.dp, vertical = 3.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Box(
            Modifier
                .size(6.dp)
                .clip(CircleShape)
                .background(fg)
        )
        Spacer(Modifier.width(6.dp))
        Text(text, color = fg, fontSize = 11.sp, fontWeight = FontWeight.Medium)
    }
}

@Composable
fun ScreenHead(eyebrow: String? = null, title: String, sub: String? = null) {
    val c = LocalEgColors.current
    Column(Modifier.fillMaxWidth()) {
        if (eyebrow != null) {
            Text(eyebrow, color = c.ink3, fontSize = 12.sp)
            Spacer(Modifier.height(2.dp))
        }
        Text(title, color = c.ink, fontSize = 23.sp, fontWeight = FontWeight.Bold)
        if (sub != null) {
            Spacer(Modifier.height(4.dp))
            Text(sub, color = c.ink2, fontSize = 12.5.sp, lineHeight = 20.sp)
        }
        Spacer(Modifier.height(10.dp))
    }
}

@Composable
fun SectionHead(title: String, action: String? = null, onAction: (() -> Unit)? = null) {
    val c = LocalEgColors.current
    Row(
        Modifier.fillMaxWidth().padding(top = 4.dp, bottom = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween
    ) {
        Text(title, color = c.ink, fontSize = 16.sp, fontWeight = FontWeight.Bold)
        if (action != null && onAction != null) {
            Text(
                action,
                color = c.accent,
                fontSize = 12.sp,
                modifier = Modifier.clickable { onAction() }.padding(4.dp)
            )
        }
    }
}

@Composable
fun AppButton(
    text: String,
    modifier: Modifier = Modifier,
    primary: Boolean = false,
    small: Boolean = false,
    enabled: Boolean = true,
    onClick: () -> Unit
) {
    val c = LocalEgColors.current
    val bg = if (primary) c.primaryBg else c.card2
    val fg = if (primary) c.primaryFg else c.ink
    Box(
        modifier = modifier
            .clip(RoundedCornerShape(12.dp))
            .background(if (enabled) bg else c.neutralBg)
            .border(BorderStroke(1.dp, if (primary) bg else c.line), RoundedCornerShape(12.dp))
            .clickable(enabled = enabled) { onClick() }
            .padding(horizontal = if (small) 10.dp else 16.dp, vertical = if (small) 6.dp else 11.dp),
        contentAlignment = Alignment.Center
    ) {
        Text(
            text,
            color = if (enabled) fg else c.ink3,
            fontSize = if (small) 12.sp else 14.sp,
            fontWeight = FontWeight.Medium,
            textAlign = TextAlign.Center
        )
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun ChipRow(
    items: List<Pair<String, String>>,
    selected: String,
    onSelect: (String) -> Unit
) {
    val c = LocalEgColors.current
    // Wrapping, not scrolling: every filter stays visible at 360dp and nothing hides
    // behind an edge with no affordance.
    FlowRow(
        modifier = Modifier.fillMaxWidth().padding(vertical = 6.dp),
        horizontalArrangement = Arrangement.spacedBy(6.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp)
    ) {
        items.forEach { (id, label) ->
            val on = id == selected
            Box(
                Modifier
                    .clip(RoundedCornerShape(50))
                    .background(if (on) c.accentWash else c.neutralBg)
                    .border(BorderStroke(1.dp, if (on) c.accent else c.line), RoundedCornerShape(50))
                    .clickable { onSelect(id) }
                    .padding(horizontal = 11.dp, vertical = 5.dp)
            ) {
                Text(
                    label,
                    color = if (on) c.accent else c.ink2,
                    fontSize = 12.sp,
                    maxLines = 1,
                    softWrap = false
                )
            }
        }
    }
}

@Composable
fun LoadingBlock(text: String = "بيتم التحميل…") {
    val c = LocalEgColors.current
    Row(
        Modifier.fillMaxWidth().padding(vertical = 28.dp),
        horizontalArrangement = Arrangement.Center,
        verticalAlignment = Alignment.CenterVertically
    ) {
        CircularProgressIndicator(modifier = Modifier.size(18.dp), color = c.accent, strokeWidth = 2.dp)
        Spacer(Modifier.width(10.dp))
        Text(text, color = c.ink2, fontSize = 13.sp)
    }
}

@Composable
fun ErrorBlock(message: String, onRetry: () -> Unit) {
    val c = LocalEgColors.current
    AppCard {
        Text("مش قادر أكمّل", color = c.red, fontSize = 14.sp, fontWeight = FontWeight.Bold)
        Spacer(Modifier.height(4.dp))
        Text(message, color = c.ink2, fontSize = 12.5.sp, lineHeight = 19.sp)
        Spacer(Modifier.height(10.dp))
        AppButton("جرّب تاني", primary = true, small = true, onClick = onRetry)
    }
}

@Composable
fun EmptyBlock(text: String) {
    val c = LocalEgColors.current
    Box(
        Modifier.fillMaxWidth().padding(vertical = 26.dp),
        contentAlignment = Alignment.Center
    ) {
        Text(text, color = c.ink3, fontSize = 13.sp, textAlign = TextAlign.Center)
    }
}

@Composable
fun AppTextField(
    label: String,
    value: String,
    onChange: (String) -> Unit,
    modifier: Modifier = Modifier,
    singleLine: Boolean = true,
    isPassword: Boolean = false,
    placeholder: String? = null
) {
    val c = LocalEgColors.current
    Column(modifier.fillMaxWidth()) {
        FieldLabel(label)
        Spacer(Modifier.height(4.dp))
        androidx.compose.material3.OutlinedTextField(
            value = value,
            onValueChange = onChange,
            singleLine = singleLine,
            visualTransformation = if (isPassword) {
                androidx.compose.ui.text.input.PasswordVisualTransformation()
            } else {
                androidx.compose.ui.text.input.VisualTransformation.None
            },
            placeholder = if (placeholder != null) {
                { Text(placeholder, color = c.ink3, fontSize = 12.5.sp) }
            } else null,
            shape = RoundedCornerShape(11.dp),
            colors = androidx.compose.material3.OutlinedTextFieldDefaults.colors(
                focusedTextColor = c.ink,
                unfocusedTextColor = c.ink,
                focusedContainerColor = c.card2,
                unfocusedContainerColor = c.card2,
                focusedBorderColor = c.accent,
                unfocusedBorderColor = c.line2,
                cursorColor = c.accent
            ),
            modifier = Modifier.fillMaxWidth()
        )
    }
}

@Composable
fun AppFormError(text: String?) {
    if (text.isNullOrBlank()) return
    val c = LocalEgColors.current
    Box(
        Modifier
            .fillMaxWidth()
            .padding(top = 6.dp)
            .clip(RoundedCornerShape(10.dp))
            .background(c.redWash)
            .padding(10.dp)
    ) {
        Text(text, color = c.red, fontSize = 12.sp, lineHeight = 18.sp)
    }
}

@Composable
fun FieldLabel(text: String) {
    Text(text, color = LocalEgColors.current.ink2, fontSize = 12.sp, fontWeight = FontWeight.Medium)
}

@Composable
fun AppHeader(
    theme: ThemeId,
    onTheme: (ThemeId) -> Unit,
    onAvatar: () -> Unit,
    onBell: () -> Unit,
    bellCount: Int,
    onLogout: () -> Unit
) {
    val c = LocalEgColors.current
    var menu by remember { mutableStateOf(false) }
    Row(
        Modifier
            .fillMaxWidth()
            .background(c.ground)
            .padding(horizontal = 14.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Image(
                painter = painterResource(R.drawable.logo),
                contentDescription = "Team Ops",
                modifier = Modifier.size(30.dp).clip(RoundedCornerShape(9.dp))
            )
            Spacer(Modifier.width(8.dp))
            Text("Team Ops", color = c.ink, fontSize = 14.sp, fontWeight = FontWeight.Bold)
        }
        Row(verticalAlignment = Alignment.CenterVertically) {
            Box {
                Box(
                    Modifier
                        .size(30.dp)
                        .clip(RoundedCornerShape(9.dp))
                        .background(c.neutralBg)
                        .border(BorderStroke(1.dp, c.line), RoundedCornerShape(9.dp))
                        .clickable { menu = true },
                    contentAlignment = Alignment.Center
                ) {
                    Box(
                        Modifier
                            .size(16.dp)
                            .clip(CircleShape)
                            .background(Brush.horizontalGradient(listOf(c.accent, c.ground)))
                    )
                }
                DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
                    ThemeId.entries.forEach { item ->
                        DropdownMenuItem(
                            text = {
                                Text(
                                    item.label + if (item == theme) "  ✓" else "",
                                    color = if (item == theme) c.accent else c.ink,
                                    fontSize = 13.sp
                                )
                            },
                            onClick = {
                                onTheme(item)
                                menu = false
                            }
                        )
                    }
                    androidx.compose.material3.HorizontalDivider(color = c.line)
                    DropdownMenuItem(
                        text = { Text("تسجيل الخروج", color = c.red, fontSize = 13.sp) },
                        onClick = {
                            menu = false
                            onLogout()
                        }
                    )
                }
            }
            Spacer(Modifier.width(6.dp))
            Box(
                Modifier
                    .size(30.dp)
                    .clip(RoundedCornerShape(9.dp))
                    .background(c.neutralBg)
                    .border(BorderStroke(1.dp, c.line), RoundedCornerShape(9.dp))
                    .clickable { onBell() },
                contentAlignment = Alignment.Center
            ) {
                Text("🔔", fontSize = 13.sp)
                if (bellCount > 0) {
                    Box(
                        Modifier
                            .align(Alignment.TopEnd)
                            .padding(4.dp)
                            .size(6.dp)
                            .clip(CircleShape)
                            .background(c.badgeBg)
                    )
                }
            }
            Spacer(Modifier.width(6.dp))
            Image(
                painter = painterResource(R.drawable.avatar),
                contentDescription = "شعار الفريق",
                modifier = Modifier
                    .size(30.dp)
                    .clip(CircleShape)
                    .clickable { onAvatar() }
            )
        }
    }
}

@Composable
fun TabsRow(current: String, onSelect: (String) -> Unit) {
    val c = LocalEgColors.current
    // The audit log keeps its own way in from the header bell, which leaves the
    // fifth tab free for the office itself.
    val tabs = listOf("office" to "المكتب", "tasks" to "المهام", "directory" to "الدليل", "agents" to "الوكلاء", "departments" to "الأقسام")
    Row(
        Modifier
            .fillMaxWidth()
            .background(c.ground2)
            .padding(horizontal = 8.dp, vertical = 6.dp),
        horizontalArrangement = Arrangement.SpaceBetween
    ) {
        tabs.forEach { (id, label) ->
            val on = id == current
            Box(
                Modifier
                    .clip(RoundedCornerShape(10.dp))
                    .background(if (on) c.card else Color.Transparent)
                    .clickable { onSelect(id) }
                    .padding(horizontal = 8.dp, vertical = 6.dp)
            ) {
                Text(
                    label,
                    color = if (on) c.ink else c.ink3,
                    fontSize = 12.sp,
                    fontWeight = if (on) FontWeight.Bold else FontWeight.Normal
                )
            }
        }
    }
}

@Composable
fun Footer() {
    val c = LocalEgColors.current
    Row(
        Modifier.fillMaxWidth().padding(vertical = 16.dp),
        horizontalArrangement = Arrangement.Center,
        verticalAlignment = Alignment.CenterVertically
    ) {
        Text("", color = c.ink3, fontSize = 11.sp)
        Spacer(Modifier.width(8.dp))
        Text("·", color = c.ink3, fontSize = 11.sp)
        Spacer(Modifier.width(8.dp))
        Text("v" + BuildConfig.VERSION_NAME, color = c.ink3, fontSize = 11.sp)
    }
}
