package org.levimc.launcher.core.mods.inbuilt.overlay;

import android.content.Context;
import android.view.Gravity;
import android.widget.LinearLayout;
import android.widget.SeekBar;
import android.widget.TextView;
import org.levimc.launcher.core.minecraft.AvelisFullbright;
import org.levimc.launcher.core.minecraft.MinecraftActivity;

final class AvelisFullbrightSettings {
    private final Context context;
    AvelisFullbrightSettings(Context context, MinecraftActivity game, ModMenuTheme theme, LinearLayout host) {
        this.context=context;
        TextView heading=theme.label("Fullbright",14,true);
        heading.setPadding(0,theme.dp(14),0,theme.dp(5));host.addView(heading);
        TextView status=theme.label("",10,false);
        LinearLayout row=new LinearLayout(context);
        row.setGravity(Gravity.CENTER_VERTICAL);row.setPadding(theme.dp(10),theme.dp(4),theme.dp(8),theme.dp(4));
        row.setBackground(theme.shape(theme.raised,theme.corner,true));host.addView(row,new LinearLayout.LayoutParams(-1,-2));
        row.addView(theme.label(tr("Aktifkan Fullbright","Enable Fullbright"),12,true),new LinearLayout.LayoutParams(0,-2,1));
        ModMenuToggle toggle=new ModMenuToggle(context);theme.toggle(toggle);
        toggle.setContentDescription("Fullbright");row.addView(toggle,new LinearLayout.LayoutParams(theme.dp(44),theme.dp(40)));
        int desired=AvelisFullbright.desired(game);
        TextView intensity=theme.label("",11,false);host.addView(intensity);
        SeekBar slider=new SeekBar(context);slider.setMin(1);slider.setMax(100);slider.setProgress(desired>0?desired:100);theme.seek(slider);
        slider.setContentDescription("Fullbright intensity");
        host.addView(slider,new LinearLayout.LayoutParams(-1,theme.dp(40)));
        toggle.setChecked(desired>0);slider.setEnabled(desired>0);
        intensity.setText(tr("Intensitas: ","Intensity: ")+slider.getProgress()+"%");
        int applied=AvelisFullbright.status();
        status.setText(applied==1?tr("Patch aktif · tampilan belum terverifikasi","Patch applied · visual output unverified"):applied<0?tr("Tidak didukung oleh renderer ini","Unsupported renderer"):tr("Fullbright belum aktif","Fullbright inactive"));
        host.addView(status);
        host.addView(theme.label(tr("Eksperimental. Gunakan pada dunia yang mengizinkan mod. Simpan, lalu tutup dan buka ulang Minecraft. Tidak menggunakan efek potion.",
            "Experimental. Use in worlds permitting mods. Save, close and reopen Minecraft. No potion effect."),10,false));
        toggle.setOnCheckedChangeListener((button,on)->{
            slider.setEnabled(on);
            boolean saved=AvelisFullbright.save(game,on?slider.getProgress():0);
            status.setText(saved?tr("Tersimpan · menunggu restart","Saved · restart required"):tr("Gagal menyimpan","Save failed"));
        });
        slider.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener(){
            public void onProgressChanged(SeekBar seek,int value,boolean fromUser){intensity.setText(tr("Intensitas: ","Intensity: ")+value+"%");}
            public void onStartTrackingTouch(SeekBar seek){}
            public void onStopTrackingTouch(SeekBar seek){if(toggle.isChecked()){boolean saved=AvelisFullbright.save(game,seek.getProgress());status.setText(saved?tr("Tersimpan · menunggu restart","Saved · restart required"):tr("Gagal menyimpan","Save failed"));}}
        });
    }
    private String tr(String id,String en){return "id".equals(context.getResources().getConfiguration().getLocales().get(0).getLanguage())?id:en;}
}
