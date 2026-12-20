package com.alice.assistant;

import com.getcapacitor.BridgeActivity;
import android.os.Bundle;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(AliceSecureSessionPlugin.class);
        registerPlugin(AliceReminderPlugin.class);
        registerPlugin(DiarySharePlugin.class);
        super.onCreate(savedInstanceState);
    }
}
