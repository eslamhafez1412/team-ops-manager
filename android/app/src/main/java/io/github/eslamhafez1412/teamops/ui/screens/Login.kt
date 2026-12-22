package io.github.eslamhafez1412.teamops.ui.screens

import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import io.github.eslamhafez1412.teamops.R
import io.github.eslamhafez1412.teamops.ui.AppState
import io.github.eslamhafez1412.teamops.ui.AppButton
import io.github.eslamhafez1412.teamops.ui.AppCard
import io.github.eslamhafez1412.teamops.ui.FieldLabel
import io.github.eslamhafez1412.teamops.ui.LocalEgColors

@Composable
fun LoginScreen(state: AppState) {
    val authState by state.authVm.state.collectAsState()
    val c = LocalEgColors.current
    var email by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }

    Column(
        Modifier
            .fillMaxWidth()
            .padding(horizontal = 20.dp, vertical = 28.dp),
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        Image(
            painter = painterResource(R.drawable.logo),
            contentDescription = "Team Ops",
            modifier = Modifier.size(66.dp).clip(RoundedCornerShape(18.dp))
        )
        Spacer(Modifier.height(12.dp))
        Text("Team Ops", color = c.ink, fontSize = 22.sp, fontWeight = FontWeight.Bold)
        Spacer(Modifier.height(4.dp))
        Text(
            "مدير الشركة بالوكلاء. ادخل بحساب الشركة.",
            color = c.ink2,
            fontSize = 12.5.sp,
            textAlign = TextAlign.Center
        )
        Spacer(Modifier.height(22.dp))

        Column(Modifier.fillMaxWidth()) {
            FieldLabel("البريد الإلكتروني")
            Spacer(Modifier.height(6.dp))
            OutlinedTextField(
                value = email,
                onValueChange = { email = it },
                singleLine = true,
                placeholder = { Text("name@teamops.com", color = c.ink3, fontSize = 13.sp) },
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email, imeAction = ImeAction.Next),
                shape = RoundedCornerShape(12.dp),
                colors = OutlinedTextFieldDefaults.colors(
                    focusedTextColor = c.ink,
                    unfocusedTextColor = c.ink,
                    focusedContainerColor = c.card,
                    unfocusedContainerColor = c.card,
                    focusedBorderColor = c.accent,
                    unfocusedBorderColor = c.line2,
                    cursorColor = c.accent
                ),
                modifier = Modifier.fillMaxWidth()
            )
            Spacer(Modifier.height(14.dp))
            FieldLabel("كلمة المرور")
            Spacer(Modifier.height(6.dp))
            OutlinedTextField(
                value = password,
                onValueChange = { password = it },
                singleLine = true,
                visualTransformation = PasswordVisualTransformation(),
                placeholder = { Text("••••••••", color = c.ink3, fontSize = 13.sp) },
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, imeAction = ImeAction.Done),
                shape = RoundedCornerShape(12.dp),
                colors = OutlinedTextFieldDefaults.colors(
                    focusedTextColor = c.ink,
                    unfocusedTextColor = c.ink,
                    focusedContainerColor = c.card,
                    unfocusedContainerColor = c.card,
                    focusedBorderColor = c.accent,
                    unfocusedBorderColor = c.line2,
                    cursorColor = c.accent
                ),
                modifier = Modifier.fillMaxWidth()
            )
        }

        Spacer(Modifier.height(18.dp))
        if (authState.error != null) {
            AppCard {
                Text(authState.error ?: "", color = c.red, fontSize = 12.5.sp, lineHeight = 19.sp)
            }
            Spacer(Modifier.height(12.dp))
        }
        AppButton(
            text = if (authState.busy) "بيتم الدخول…" else "دخول",
            primary = true,
            enabled = !authState.busy && email.isNotBlank() && password.isNotBlank(),
            modifier = Modifier.fillMaxWidth(),
            onClick = { state.signIn(email, password) }
        )
        Spacer(Modifier.height(10.dp))
        Text(
            "الدخول متاح لأعضاء الفريق المسجّلين بس.",
            color = c.ink3,
            fontSize = 11.5.sp,
            textAlign = TextAlign.Center
        )
        Spacer(Modifier.height(26.dp))
        Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) {
            Text("", color = c.ink3, fontSize = 11.sp)
        }
    }
}
