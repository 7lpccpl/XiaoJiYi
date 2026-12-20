package com.alice.assistant;

import android.Manifest;
import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

import androidx.core.content.ContextCompat;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.PermissionState;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import org.json.JSONObject;

import java.util.Iterator;

@CapacitorPlugin(
        name = "AliceReminders",
        permissions = {
                @Permission(alias = "notifications", strings = {Manifest.permission.POST_NOTIFICATIONS})
        }
)
public class AliceReminderPlugin extends Plugin {
    static final String PREFS = "alice_reminders";
    static final String ENTRIES = "entries";
    @PluginMethod
    public void requestPermissions(PluginCall call) {
        if (Build.VERSION.SDK_INT >= 33 && getPermissionState("notifications") != PermissionState.GRANTED) {
            requestPermissionForAlias("notifications", call, "notificationsPermissionResult");
            return;
        }
        JSObject result = new JSObject();
        result.put("granted", notificationsGranted());
        call.resolve(result);
    }

    @PermissionCallback
    private void notificationsPermissionResult(PluginCall call) {
        JSObject result = new JSObject();
        result.put("granted", notificationsGranted());
        call.resolve(result);
    }

    @PluginMethod
    public void checkExactAlarmPermission(PluginCall call) {
        JSObject result = new JSObject();
        result.put("granted", exactAlarmGranted());
        call.resolve(result);
    }

    @PluginMethod
    public void requestExactAlarmPermission(PluginCall call) {
        if (Build.VERSION.SDK_INT >= 31 && !exactAlarmGranted()) {
            Intent intent = new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM)
                    .setData(Uri.parse("package:" + getContext().getPackageName()));
            try {
                getActivity().startActivity(intent);
                JSObject result = new JSObject();
                result.put("granted", false);
                result.put("settingsOpened", true);
                call.resolve(result);
            } catch (Exception error) {
                call.reject("无法打开安卓闹钟权限设置", error);
            }
            return;
        }
        JSObject result = new JSObject();
        result.put("granted", exactAlarmGranted());
        call.resolve(result);
    }

    private boolean notificationsGranted() {
        return Build.VERSION.SDK_INT < 33 || ContextCompat.checkSelfPermission(
                getContext(), Manifest.permission.POST_NOTIFICATIONS
        ) == PackageManager.PERMISSION_GRANTED;
    }

    private boolean exactAlarmGranted() {
        if (Build.VERSION.SDK_INT < 31) return true;
        AlarmManager manager = (AlarmManager) getContext().getSystemService(Context.ALARM_SERVICE);
        return manager.canScheduleExactAlarms();
    }

    @PluginMethod
    public void replace(PluginCall call) {
        JSArray reminders = call.getArray("reminders", new JSArray());
        AlarmManager alarmManager = (AlarmManager) getContext().getSystemService(Context.ALARM_SERVICE);
        SharedPreferences preferences = getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        JSONObject oldEntries;
        try {
            oldEntries = new JSONObject(preferences.getString(ENTRIES, "{}"));
        } catch (Exception ignored) {
            oldEntries = new JSONObject();
        }

        try {
            Iterator<String> oldIds = oldEntries.keys();
            while (oldIds.hasNext()) cancelAlarm(alarmManager, oldIds.next());
            JSONObject nextEntries = new JSONObject();
            for (int index = 0; index < reminders.length(); index += 1) {
                JSONObject reminder = reminders.getJSONObject(index);
                String id = reminder.optString("id", "");
                long atMillis = reminder.optLong("atMillis", 0L);
                if (id.isEmpty() || atMillis <= System.currentTimeMillis()) continue;
                scheduleAlarm(alarmManager, reminder);
                nextEntries.put(id, reminder);
            }
            preferences.edit().putString(ENTRIES, nextEntries.toString()).apply();
            call.resolve();
        } catch (Exception error) {
            call.reject("无法安排安卓提醒", error);
        }
    }

    @PluginMethod
    public void clear(PluginCall call) {
        AlarmManager alarmManager = (AlarmManager) getContext().getSystemService(Context.ALARM_SERVICE);
        SharedPreferences preferences = getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        try {
            JSONObject entries = new JSONObject(preferences.getString(ENTRIES, "{}"));
            Iterator<String> ids = entries.keys();
            while (ids.hasNext()) cancelAlarm(alarmManager, ids.next());
        } catch (Exception ignored) {
            // A corrupt local reminder index should not block the user from clearing reminders.
        }
        preferences.edit().clear().apply();
        call.resolve();
    }

    static void reschedule(Context context) {
        AlarmManager alarmManager = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        SharedPreferences preferences = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        try {
            JSONObject entries = new JSONObject(preferences.getString(ENTRIES, "{}"));
            Iterator<String> ids = entries.keys();
            while (ids.hasNext()) {
                JSONObject reminder = entries.getJSONObject(ids.next());
                if (reminder.optLong("atMillis", 0L) > System.currentTimeMillis()) {
                    scheduleAlarm(context, alarmManager, reminder);
                }
            }
        } catch (Exception ignored) {
            // Ignore stale/corrupt data; the next app open will rebuild the schedule.
        }
    }

    private void scheduleAlarm(AlarmManager alarmManager, JSONObject reminder) {
        scheduleAlarm(getContext(), alarmManager, reminder);
    }

    private static void scheduleAlarm(Context context, AlarmManager alarmManager, JSONObject reminder) {
        String id = reminder.optString("id", "");
        Intent intent = new Intent(context, AliceReminderReceiver.class)
                .setAction(AliceReminderReceiver.ACTION_REMIND)
                .putExtra("id", id)
                .putExtra("title", reminder.optString("title", "Alice 提醒"))
                .putExtra("body", reminder.optString("body", "该开始下一项安排了。"))
                .putExtra("route", reminder.optString("route", "/today"));
        PendingIntent pendingIntent = PendingIntent.getBroadcast(
                context,
                stableRequestCode(id),
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
        long atMillis = reminder.optLong("atMillis", 0L);
        try {
            if (Build.VERSION.SDK_INT >= 23) {
                alarmManager.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, atMillis, pendingIntent);
            } else {
                alarmManager.setExact(AlarmManager.RTC_WAKEUP, atMillis, pendingIntent);
            }
        } catch (SecurityException error) {
            alarmManager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, atMillis, pendingIntent);
        }
    }

    private void cancelAlarm(AlarmManager alarmManager, String id) {
        Intent intent = new Intent(getContext(), AliceReminderReceiver.class)
                .setAction(AliceReminderReceiver.ACTION_REMIND)
                .putExtra("id", id);
        PendingIntent pendingIntent = PendingIntent.getBroadcast(
                getContext(), stableRequestCode(id), intent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
        alarmManager.cancel(pendingIntent);
        pendingIntent.cancel();
    }

    private static int stableRequestCode(String id) {
        return id.hashCode() & 0x7fffffff;
    }
}
