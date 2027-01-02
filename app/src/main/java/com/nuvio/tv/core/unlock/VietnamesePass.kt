package com.nuvio.tv.core.unlock

import android.content.Context
import android.content.SharedPreferences
import android.util.Log
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import okhttp3.Interceptor
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.util.concurrent.TimeUnit

/**
 * Unlocks narration and the Vietnamese addons with a code the owner sets on the server.
 * The TV keeps only the pass the server hands back, never the code itself.
 */
object VietnamesePass {
    enum class State { UNKNOWN, LOCKED, UNLOCKED }
    enum class Result { UNLOCKED, WRONG_CODE, TOO_MANY_TRIES, NO_CONNECTION }

    const val HOST = "nuviotv.18120.workers.dev"
    const val HEADER = "x-khoa"
    private const val TAG = "VietnamesePass"
    private const val KEY_PASS = "pass"
    private val RETRY_DELAYS_MS = listOf(0L, 5_000L, 20_000L, 60_000L)

    private val client by lazy { OkHttpClient.Builder().callTimeout(15, TimeUnit.SECONDS).build() }
    private var prefs: SharedPreferences? = null
    private val _state = MutableStateFlow(State.UNKNOWN)
    val state: StateFlow<State> = _state.asStateFlow()

    @Volatile
    var pass: String? = null
        private set

    val isUnlocked: Boolean get() = _state.value == State.UNLOCKED

    /** Reads the saved pass at once, then asks the server whether it is still good. */
    fun init(context: Context, scope: CoroutineScope) {
        prefs = context.getSharedPreferences("vietnamese_pass", Context.MODE_PRIVATE)
        pass = prefs?.getString(KEY_PASS, null)
        if (pass != null) _state.value = State.UNLOCKED
        scope.launch {
            for (wait in RETRY_DELAYS_MS) {
                delay(wait)
                // Without a connection the saved pass stays valid.
                if (check() != Result.NO_CONNECTION) break
            }
        }
    }

    suspend fun unlock(code: String): Result = ask(JSONObject().put("code", code), sentPass = null)

    /** Call when the server turned the saved pass down, for example after the owner changed the code. */
    fun rejected(sentPass: String?) {
        if (sentPass == pass) store(null)
    }

    private suspend fun check(): Result {
        val current = pass
        return ask(JSONObject().apply { current?.let { put("pass", it) } }, sentPass = current)
    }

    private suspend fun ask(body: JSONObject, sentPass: String?): Result = withContext(Dispatchers.IO) {
        val before = pass
        try {
            val request = Request.Builder()
                .url("https://$HOST/mo-khoa")
                .post(body.toString().toRequestBody("application/json".toMediaType()))
                .build()
            client.newCall(request).execute().use { response ->
                when (response.code) {
                    200 -> {
                        val received = JSONObject(response.body?.string().orEmpty()).getString("pass")
                        store(received)
                        Result.UNLOCKED
                    }
                    401 -> {
                        // A mistyped code must not cancel a pass that still works,
                        // nor may a slow check undo an unlock made meanwhile.
                        if (!body.has("code") && before == sentPass && pass == sentPass) store(null)
                        Result.WRONG_CODE
                    }
                    429 -> Result.TOO_MANY_TRIES
                    else -> Result.NO_CONNECTION
                }
            }
        } catch (e: Exception) {
            Log.w(TAG, "Could not reach the server", e)
            Result.NO_CONNECTION
        }
    }

    @Synchronized
    private fun store(value: String?) {
        pass = value
        prefs?.edit()?.apply { if (value == null) remove(KEY_PASS) else putString(KEY_PASS, value) }?.apply()
        _state.value = if (value == null) State.LOCKED else State.UNLOCKED
    }

    /** Adds the pass to requests for the owner's server and to no others. */
    val interceptor = Interceptor { chain ->
        val request = chain.request()
        val current = pass
        if (current == null || !request.isHttps || !request.url.host.equals(HOST, ignoreCase = true)) {
            chain.proceed(request)
        } else {
            chain.proceed(request.newBuilder().header(HEADER, current).build())
        }
    }
}
