package com.alice.assistant;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Build;

import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;

public class AliceReminderReceiver extends BroadcastReceiver {
    static final String ACTION_REMIND = "com.alice.assistant.ACTION_REMIND";
    private static final String CHANNEL_ID = "alice_schedule_reminders";

    @Override
    public void onReceive(Context context, Intent intent) {
        if (!ACTION_REMIND.equals(intent.getAction())) return;
        createChannel(context);
        String id = intent.getStringExtra("id");
        String title = intent.getStringExtra("title");
        String body = intent.getStringExtra("body");
        String route = intent.getStringExtra("route");
        Intent launch = context.getPackageManager().getLaunchIntentForPackage(context.getPackageName());
        if (launch == null) return;
        launch.setFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        launch.putExtra("alice_route", route == null ? "/today" : route);
        PendingIntent pendingIntent = PendingIntent.getActivity(
                context,
                id == null ? 1 : id.hashCode(),
                launch,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
        NotificationCompat.Builder notification = new NotificationCompat.Builder(context, CHANNEL_ID)
                .setSmallIcon(com.alice.assistant.R.drawable.ic_launcher_foreground)
                .setContentTitle(title == null ? "Alice 提醒" : title)
                .setContentText(body == null ? "该开始下一项安排了。" : body)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setCategory(NotificationCompat.CATEGORY_REMINDER)
                .setAutoCancel(true)
                .setContentIntent(pendingIntent);
        if (Build.VERSION.SDK_INT < 33 || NotificationManagerCompat.from(context).areNotificationsEnabled()) {
            NotificationManagerCompat.from(context).notify(id == null ? 1 : id.hashCode(), notification.build());
        }
    }

    private static void createChannel(Context context) {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID,
                "小记忆日程提醒",
                NotificationManager.IMPORTANCE_HIGH
        );
        channel.setDescription("任务开始前的日程提醒");
        context.getSystemService(NotificationManager.class).createNotificationChannel(channel);
    }
}
