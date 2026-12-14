package org.levimc.launcher.core.mods.inbuilt.overlay;

import android.app.AlertDialog;
import android.content.Context;
import android.view.Gravity;
import android.view.View;
import android.widget.ArrayAdapter;
import android.widget.LinearLayout;
import android.widget.Spinner;
import android.widget.TextView;
import android.widget.AdapterView;
import org.levimc.launcher.core.minecraft.AvelisXrayPack;
import org.levimc.launcher.core.minecraft.MinecraftActivity;
import java.util.ArrayList;
import java.util.List;

final class AvelisXraySettings {
    private final Context context;
    private final MinecraftActivity game;
    private final ModMenuTheme theme;
    private final Spinner worlds;
    private final TextView status;
    private final ModMenuToggle toggle;
    private List<AvelisXrayPack.LocalWorld> entries = new ArrayList<>();
    private boolean updating;
    AvelisXraySettings(Context context, MinecraftActivity game, ModMenuTheme theme, LinearLayout host) {
        this.context=context;this.game=game;this.theme=theme;
        TextView heading=theme.label("X-Ray Glass",14,true);
        heading.setPadding(0,theme.dp(14),0,theme.dp(4));host.addView(heading);
        host.addView(theme.label(tr("Resource pack eksperimental untuk dunia milik sendiri. Tidak mengubah blok, bukan mode anti-cheat. Memerlukan restart Minecraft.",
            "Experimental resource pack for your own local worlds. Does not change blocks or bypass anti-cheat. Restart Minecraft to apply."),10,false));
        worlds=new Spinner(context);host.addView(worlds,new LinearLayout.LayoutParams(-1,theme.dp(42)));
        LinearLayout row=new LinearLayout(context);row.setGravity(Gravity.CENTER_VERTICAL);row.setPadding(theme.dp(10),theme.dp(4),theme.dp(8),theme.dp(4));
        row.setBackground(theme.shape(theme.raised,theme.corner,true));host.addView(row,new LinearLayout.LayoutParams(-1,-2));
        row.addView(theme.label("X-Ray",12,true),new LinearLayout.LayoutParams(0,-2,1));
        toggle=new ModMenuToggle(context);theme.toggle(toggle);toggle.setContentDescription("X-Ray for selected local world");
        row.addView(toggle,new LinearLayout.LayoutParams(theme.dp(44),theme.dp(40)));
        status=theme.label("",11,false);status.setPadding(0,theme.dp(4),0,theme.dp(6));host.addView(status);
        TextView refresh=theme.label(tr("Muat ulang daftar dunia","Refresh local worlds"),11,false);theme.button(refresh,false);refresh.setGravity(Gravity.CENTER);host.addView(refresh);
        refresh.setOnClickListener(v->reload());
        worlds.setOnItemSelectedListener(new AdapterView.OnItemSelectedListener(){
            public void onItemSelected(AdapterView<?> parent,View view,int position,long id){render();}
            public void onNothingSelected(AdapterView<?> parent){render();}
        });
        toggle.setOnCheckedChangeListener((button,checked)->{
            if(updating)return;
            AvelisXrayPack.LocalWorld world=selected();if(world==null){render();return;}
            if(checked){
                new AlertDialog.Builder(context).setTitle("X-Ray Glass")
                    .setMessage(tr("Aktifkan hanya pada dunia pribadi yang kamu miliki. Perubahan diterapkan setelah Minecraft ditutup dan dibuka kembali.",
                        "Enable only in a private world you own. Changes apply after Minecraft is closed and reopened."))
                    .setPositiveButton(tr("Aktifkan","Enable"),(d,w)->schedule(world,true))
                    .setNegativeButton(tr("Batal","Cancel"),(d,w)->render()).setOnCancelListener(d->render()).show();
            }else schedule(world,false);
        });
        reload();
    }
    private String tr(String id,String en){return "id".equals(context.getResources().getConfiguration().getLocales().get(0).getLanguage())?id:en;}
    private AvelisXrayPack.LocalWorld selected(){int i=worlds.getSelectedItemPosition();return i>=0&&i<entries.size()?entries.get(i):null;}
    private void reload(){
        AvelisXrayPack.LocalWorld before=selected();String path=before==null?null:before.getPath();
        try{entries=AvelisXrayPack.list(game,game.avelisMapRoots());}catch(Exception e){entries=new ArrayList<>();}
        List<String> names=new ArrayList<>();int index=0;
        for(int i=0;i<entries.size();i++){AvelisXrayPack.LocalWorld world=entries.get(i);names.add(world.getName());if(world.getPath().equals(path))index=i;}
        ArrayAdapter<String> adapter=new ArrayAdapter<>(context,android.R.layout.simple_spinner_item,names);adapter.setDropDownViewResource(android.R.layout.simple_spinner_dropdown_item);worlds.setAdapter(adapter);
        if(!entries.isEmpty())worlds.setSelection(index);render();
    }
    private void render(){
        AvelisXrayPack.LocalWorld world=selected();updating=true;toggle.setEnabled(world!=null);
        toggle.setChecked(world!=null&&(world.getPending()!=null?world.getPending():world.getEnabled()));updating=false;
        if(world==null)status.setText(tr("Tidak ada dunia lokal yang dapat diakses.","No accessible local worlds."));
        else if(world.getPending()!=null)status.setText(tr("Menunggu restart: ","Pending restart: ")+(world.getPending()?"ON":"OFF"));
        else status.setText((world.getEnabled()?"ON":"OFF")+tr(" · Status konfigurasi pack, bukan verifikasi renderer."," · Pack configuration, not renderer verification."));
    }
    private void schedule(AvelisXrayPack.LocalWorld world,boolean enabled){
        boolean success=false;try{success=AvelisXrayPack.schedule(game,game.avelisMapRoots(),world.getPath(),enabled);}catch(Exception ignored){}
        reload();if(!success)status.setText(tr("Gagal menyimpan perubahan.","Could not save change."));
    }
}
