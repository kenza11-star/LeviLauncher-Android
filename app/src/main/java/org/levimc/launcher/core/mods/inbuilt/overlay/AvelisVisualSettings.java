package org.levimc.launcher.core.mods.inbuilt.overlay;

import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.view.Gravity;
import android.widget.LinearLayout;
import android.widget.TextView;
import org.levimc.launcher.core.minecraft.MinecraftActivity;
import org.levimc.launcher.core.minecraft.AvelisLocalMapReader;
import org.json.JSONObject;
import android.view.View;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Real vanilla effect through explicit owner-issued script commands; never claims a command has run. */
final class AvelisVisualSettings {
    private final Context context; private final ModMenuTheme theme; private final LinearLayout host;
    private final TextView status; private final AvelisLocalMapReader reader; private ExecutorService executor;
    private final Runnable refresh=new Runnable(){
        public void run(){if(!host.isAttachedToWindow())return;
            if(host.isShown()&&executor!=null)executor.execute(()->{JSONObject frame=reader.read();host.post(()->{if(host.isAttachedToWindow())status.setText(frame==null||!frame.has("nightVision")?tr("Status belum diketahui","Status unknown"):frame.optBoolean("nightVision")?"Night Vision: ON":"Night Vision: OFF");});});
            host.postDelayed(this,2500);
        }
    };
    AvelisVisualSettings(Context context,MinecraftActivity game,ModMenuTheme theme,LinearLayout host){
        this.context=context;this.theme=theme;this.host=host;reader=new AvelisLocalMapReader(game.avelisMapRoots());
        host.addView(theme.label("Night Vision",14,true));status=theme.label(tr("Status belum diketahui","Status unknown"),11,false);host.addView(status);
        host.addView(theme.label(tr("Efek Minecraft asli, untuk dunia pribadi dengan cheats dan pack AvelisMC aktif. Tombol menyalin perintah; tempel ke chat Minecraft untuk menjalankannya. ON berlaku satu jam.", "Actual Minecraft effect in a private world with cheats and the AvelisMC pack enabled. Buttons copy commands; paste into Minecraft chat to execute. ON lasts one hour."),10,false));
        button(tr("Salin perintah ON","Copy ON command"),"/scriptevent avelis:nightvision on");
        button(tr("Salin perintah OFF","Copy OFF command"),"/scriptevent avelis:nightvision off");
        new AvelisFullbrightSettings(context, game, theme, host);
        new AvelisXraySettings(context, game, theme, host);
        host.addOnAttachStateChangeListener(new View.OnAttachStateChangeListener(){
            public void onViewAttachedToWindow(View v){executor=Executors.newSingleThreadExecutor();host.removeCallbacks(refresh);host.post(refresh);}
            public void onViewDetachedFromWindow(View v){host.removeCallbacks(refresh);if(executor!=null)executor.shutdownNow();executor=null;}
        });
    }
    private String tr(String id,String en){return "id".equals(context.getResources().getConfiguration().getLocales().get(0).getLanguage())?id:en;}
    private void button(String title,String command){TextView b=theme.label(title,11,false);theme.button(b,false);b.setGravity(Gravity.CENTER);LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(-1,-2);p.setMargins(0,theme.dp(5),0,theme.dp(5));host.addView(b,p);b.setOnClickListener(v->{ClipboardManager cm=(ClipboardManager)context.getSystemService(Context.CLIPBOARD_SERVICE);if(cm!=null){cm.setPrimaryClip(ClipData.newPlainText("AvelisMC Night Vision",command));android.widget.Toast.makeText(context,tr("Perintah disalin","Command copied"),android.widget.Toast.LENGTH_SHORT).show();}});}
}
