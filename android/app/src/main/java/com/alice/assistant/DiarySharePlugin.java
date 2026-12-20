package com.alice.assistant;

import android.content.Intent;
import android.net.Uri;
import android.util.Base64;
import androidx.core.content.FileProvider;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;

@CapacitorPlugin(name = "DiaryShare")
public class DiarySharePlugin extends Plugin {
    @PluginMethod
    public void share(PluginCall call) {
        try {
            String data = call.getString("png");
            if (data == null || data.length() > 8000000 || !data.startsWith("iVBORw0KGgo")) {
                call.reject("Invalid PNG");
                return;
            }
            File file = File.createTempFile("小记忆-", ".png", getContext().getCacheDir());
            try (FileOutputStream out = new FileOutputStream(file)) {
                out.write(Base64.decode(data, Base64.DEFAULT));
            }
            Uri uri = FileProvider.getUriForFile(getContext(),
                getContext().getPackageName() + ".fileprovider", file);
            Intent send = new Intent(Intent.ACTION_SEND).setType("image/png")
                .putExtra(Intent.EXTRA_STREAM, uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            getActivity().startActivity(Intent.createChooser(send, "分享今日插画"));
            call.resolve();
        } catch (Exception e) {
            call.reject("Cannot share cover", e);
        }
    }
}
