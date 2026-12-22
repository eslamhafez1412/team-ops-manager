package io.github.eslamhafez1412.teamops.ui

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import io.github.eslamhafez1412.teamops.R

enum class ThemeId(val label: String, val key: String) {
    OBSIDIAN("Obsidian", "obsidian"),
    IVORY("Ivory", "ivory"),
    EMERALD("Emerald", "emerald");

    companion object {
        fun fromKey(value: String?): ThemeId = entries.firstOrNull { it.key == value } ?: OBSIDIAN
    }
}

class AppColors(
    val ground: Color,
    val ground2: Color,
    val card: Color,
    val card2: Color,
    val line: Color,
    val line2: Color,
    val ink: Color,
    val ink2: Color,
    val ink3: Color,
    val accent: Color,
    val accentWash: Color,
    val amber: Color,
    val amberWash: Color,
    val red: Color,
    val redWash: Color,
    val blue: Color,
    val blueWash: Color,
    val neutralBg: Color,
    val track: Color,
    val primaryBg: Color,
    val primaryFg: Color,
    val heroTop: Color,
    val heroBottom: Color,
    val heroFg: Color,
    val heroMuted: Color,
    val heroBtnBg: Color,
    val heroBtnFg: Color,
    val badgeBg: Color,
    val badgeFg: Color,
    val avatarBg: Color,
    val avatarFg: Color,
    val isDark: Boolean
)

private val Obsidian = AppColors(
    ground = Color(0xFF04070D),
    ground2 = Color(0xFF070C16),
    card = Color(0xFF0F1626),
    card2 = Color(0xFF141D30),
    line = Color(0x2194A3B8),
    line2 = Color(0x3894A3B8),
    ink = Color(0xFFF2F6FC),
    ink2 = Color(0xFFB9C5D8),
    ink3 = Color(0xFF7B8AA2),
    accent = Color(0xFF35D39A),
    accentWash = Color(0x2435D39A),
    amber = Color(0xFFF9BD4A),
    amberWash = Color(0x24F9BD4A),
    red = Color(0xFFFB7185),
    redWash = Color(0x24FB7185),
    blue = Color(0xFF3FBCF6),
    blueWash = Color(0x243FBCF6),
    neutralBg = Color(0x1F94A3B8),
    track = Color(0x2494A3B8),
    primaryBg = Color(0xFF8B8FF5),
    primaryFg = Color(0xFF0A0F1E),
    heroTop = Color(0xFF232A52),
    heroBottom = Color(0xFF0A1120),
    heroFg = Color(0xFFF2F6FC),
    heroMuted = Color(0xFFB9C5D8),
    heroBtnBg = Color(0xFFF2F6FC),
    heroBtnFg = Color(0xFF04070D),
    badgeBg = Color(0xFFFB7185),
    badgeFg = Color(0xFF1A0A0D),
    avatarBg = Color(0xFF6366F1),
    avatarFg = Color(0xFFFFFFFF),
    isDark = true
)

private val Ivory = AppColors(
    ground = Color(0xFFF4EFE6),
    ground2 = Color(0xFFEFE9DE),
    card = Color(0xFFFFFDF8),
    card2 = Color(0xFFF2EBDD),
    line = Color(0x1A1C160C),
    line2 = Color(0x2E1C160C),
    ink = Color(0xFF14100A),
    ink2 = Color(0xFF4A4234),
    ink3 = Color(0xFF6D6454),
    accent = Color(0xFF3F7D63),
    accentWash = Color(0x1F3F7D63),
    amber = Color(0xFF9A6C25),
    amberWash = Color(0x1F9A6C25),
    red = Color(0xFFA2545B),
    redWash = Color(0x1FA2545B),
    blue = Color(0xFF3A6B8A),
    blueWash = Color(0x1F3A6B8A),
    neutralBg = Color(0x0F1C160C),
    track = Color(0x1A1C160C),
    primaryBg = Color(0xFF14100A),
    primaryFg = Color(0xFFFFFDF8),
    heroTop = Color(0xFF8A6A22),
    heroBottom = Color(0xFF14100A),
    heroFg = Color(0xFFF4EFE6),
    heroMuted = Color(0xFFC8BDA6),
    heroBtnBg = Color(0xFFF4EFE6),
    heroBtnFg = Color(0xFF14100A),
    badgeBg = Color(0xFFA2545B),
    badgeFg = Color(0xFFFFFDF8),
    avatarBg = Color(0xFF14100A),
    avatarFg = Color(0xFFF4EFE6),
    isDark = false
)

private val Emerald = AppColors(
    ground = Color(0xFF06120E),
    ground2 = Color(0xFF081814),
    card = Color(0xFF0B1D17),
    card2 = Color(0xFF123028),
    line = Color(0x1AD5E9DD),
    line2 = Color(0x2ED5E9DD),
    ink = Color(0xFFEEF5EF),
    ink2 = Color(0xFFCBDBD0),
    ink3 = Color(0xFF9DB2A5),
    accent = Color(0xFF6FC39A),
    accentWash = Color(0x246FC39A),
    amber = Color(0xFFDCB271),
    amberWash = Color(0x24DCB271),
    red = Color(0xFFCF9298),
    redWash = Color(0x29CF9298),
    blue = Color(0xFF8FB8C9),
    blueWash = Color(0x248FB8C9),
    neutralBg = Color(0x14D5E9DD),
    track = Color(0x1FD5E9DD),
    primaryBg = Color(0xFFD9BC77),
    primaryFg = Color(0xFF08120E),
    heroTop = Color(0xFF243024),
    heroBottom = Color(0xFF0A1D17),
    heroFg = Color(0xFFEEF5EF),
    heroMuted = Color(0xFFCBDBD0),
    heroBtnBg = Color(0xFFEEF5EF),
    heroBtnFg = Color(0xFF08120E),
    badgeBg = Color(0xFFCF9298),
    badgeFg = Color(0xFF1A0D10),
    avatarBg = Color(0xFFD9BC77),
    avatarFg = Color(0xFF08120E),
    isDark = true
)

fun colorsFor(theme: ThemeId): AppColors = when (theme) {
    ThemeId.OBSIDIAN -> Obsidian
    ThemeId.IVORY -> Ivory
    ThemeId.EMERALD -> Emerald
}

val LocalEgColors = staticCompositionLocalOf { Obsidian }

val AppFontFamily: FontFamily = FontFamily(
    Font(R.font.readexpro, FontWeight.Normal),
    Font(R.font.readexpro, FontWeight.Medium),
    Font(R.font.readexpro, FontWeight.Bold)
)

private val AppTypography = Typography().let { base ->
    base.copy(
        bodyLarge = base.bodyLarge.copy(fontFamily = AppFontFamily),
        bodyMedium = base.bodyMedium.copy(fontFamily = AppFontFamily),
        bodySmall = base.bodySmall.copy(fontFamily = AppFontFamily),
        titleLarge = base.titleLarge.copy(fontFamily = AppFontFamily),
        titleMedium = base.titleMedium.copy(fontFamily = AppFontFamily),
        titleSmall = base.titleSmall.copy(fontFamily = AppFontFamily),
        labelLarge = base.labelLarge.copy(fontFamily = AppFontFamily),
        labelMedium = base.labelMedium.copy(fontFamily = AppFontFamily),
        labelSmall = base.labelSmall.copy(fontFamily = AppFontFamily)
    )
}

@Composable
fun AppTheme(theme: ThemeId, content: @Composable () -> Unit) {
    val colors = colorsFor(theme)
    val scheme = if (colors.isDark) {
        darkColorScheme(
            primary = colors.accent,
            onPrimary = colors.primaryFg,
            background = colors.ground,
            onBackground = colors.ink,
            surface = colors.card,
            onSurface = colors.ink,
            error = colors.red
        )
    } else {
        lightColorScheme(
            primary = colors.accent,
            onPrimary = colors.card,
            background = colors.ground,
            onBackground = colors.ink,
            surface = colors.card,
            onSurface = colors.ink,
            error = colors.red
        )
    }
    CompositionLocalProvider(LocalEgColors provides colors) {
        MaterialTheme(colorScheme = scheme, typography = AppTypography, content = content)
    }
}
