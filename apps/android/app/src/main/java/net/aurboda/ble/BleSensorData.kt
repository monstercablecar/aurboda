package net.aurboda.ble

import android.content.Context
import android.util.Log
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import java.time.Instant

@Serializable
enum class SensorType {
  HEART_RATE,
  RUNNING_SPEED_CADENCE,
  TREADMILL,
}

data class HeartRateSample(
  val timestamp: Instant,
  val bpm: Int,
  val rrIntervals: List<Int>? = null, // in ms
)

data class CadenceSample(
  val timestamp: Instant,
  val cadence: Int, // steps per minute
  val speed: Float?, // m/s
  val strideLengthCm: Int? = null,
  val totalDistanceMeters: Float? = null,
  val isRunning: Boolean = false,
)

data class SpeedSample(
  val timestamp: Instant,
  val kmh: Float,
  val climbMeters: Double,
)

data class DiscoveredDevice(
  val address: String,
  val name: String?,
  val rssi: Int,
  val sensorType: SensorType,
)

data class ConnectedDevice(
  val address: String,
  val name: String?,
  val type: SensorType,
)

sealed class BleConnectionState {
  data object Disconnected : BleConnectionState()

  data object Connecting : BleConnectionState()

  data object Connected : BleConnectionState()

  data class Error(
    val message: String,
  ) : BleConnectionState()
}

@Serializable
data class SavedDevice(
  val address: String,
  val name: String?,
  val type: SensorType,
  val ownerId: String? = null,
) {
  fun allowedFor(owner: String?): Boolean = type != SensorType.TREADMILL || (owner != null && ownerId == owner)
}

internal fun beltAuthorized(owner: String?, start: Long, current: Long, automatic: Boolean, saved: SavedDevice?): Boolean =
  owner != null && start == current && (!automatic || (saved?.type == SensorType.TREADMILL && saved.allowedFor(owner)))

private const val PREFS_NAME = "ble_auto_reconnect"
private const val KEY_SAVED_DEVICES = "saved_devices"
private const val AUTO_RECONNECT_TAG = "AutoReconnectPrefs"

internal fun List<SavedDevice>.withoutPreference(address: String, owner: String?): List<SavedDevice> =
  filterNot { it.address == address && (if (it.type == SensorType.TREADMILL) it.ownerId == owner else owner == null) }

object AutoReconnectPrefs {
  private val json = Json { ignoreUnknownKeys = true }

  fun getSavedDevices(context: Context): List<SavedDevice> {
    val all = allDevices(context)
    if (all.none { it.type == SensorType.TREADMILL }) return all
    val owner = net.aurboda.CredentialsManager.getCredentials(context)?.let { net.aurboda.SyncAccount(it).id }
    return all.filter { it.allowedFor(owner) }
  }

  private fun allDevices(context: Context): List<SavedDevice> {
    val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
    val raw = prefs.getString(KEY_SAVED_DEVICES, null) ?: return emptyList()
    return try {
      json.decodeFromString<List<SavedDevice>>(raw)
    } catch (e: Exception) {
      Log.e(AUTO_RECONNECT_TAG, "Failed to parse saved devices", e)
      emptyList()
    }
  }

  fun addDevice(
    context: Context,
    device: SavedDevice,
  ) {
    val current = allDevices(context).withoutPreference(device.address, device.ownerId) + device
    save(context, current)
    Log.d(AUTO_RECONNECT_TAG, "Added auto-reconnect device: ${device.name} (${device.address})")
  }

  fun removeDevice(
    context: Context,
    address: String,
    owner: String?,
  ) {
    val current = allDevices(context).withoutPreference(address, owner)
    save(context, current)
    Log.d(AUTO_RECONNECT_TAG, "Removed auto-reconnect device: $address")
  }

  fun isAutoReconnectEnabled(
    context: Context,
    address: String,
  ): Boolean = getSavedDevices(context).any { it.address == address }

  private fun save(
    context: Context,
    devices: List<SavedDevice>,
  ) {
    val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
    prefs.edit().putString(KEY_SAVED_DEVICES, json.encodeToString(devices)).apply()
  }
}
