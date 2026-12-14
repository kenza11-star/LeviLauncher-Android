package org.levimc.launcher.core.mods.inbuilt.overlay;

import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.net.Uri;
import android.text.InputType;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;
import org.json.JSONArray;
import org.json.JSONObject;
import org.levimc.launcher.core.minecraft.AvelisLocalMapReader;
import org.levimc.launcher.core.minecraft.MinecraftActivity;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Native local map; seed predictions are explicitly delegated to Chunkbase. */
final class AvelisMapSettings {
    private final Context context;
    private final ModMenuTheme theme;
    private final LinearLayout host;
    private final TextView status, selected, seedSource;
    private final EditText seed;
    private final TileMap map;
    private final AvelisLocalMapReader reader;
    private ExecutorService executor;
    private String detected;
    private String selection="";
    private final android.content.SharedPreferences preferences;
    private boolean fetching=false;
    private boolean editingSeed=false;
    private final Runnable refresh=new Runnable(){
        @Override public void run(){
            if(!host.isAttachedToWindow())return;
            if(host.isShown()&&!fetching&&executor!=null){
                fetching=true; executor.execute(()->{
                    JSONObject frame=reader.read();
                    host.post(()->{
                        fetching=false;
                        if(!host.isAttachedToWindow())return;
                        map.setFrame(frame);
                        if(frame==null){status.setText(tr("Data sekitar belum tersedia. Aktifkan pack AvelisMC dan Content Log File.", "No nearby data. Enable the AvelisMC pack and Content Log File."));detected=null;}
                        else{
                            JSONArray p=frame.optJSONArray("position");
                            status.setText(frame.optString("dimension").replace("minecraft:","")+" · X "+floor(p,0)+"  Y "+floor(p,1)+"  Z "+floor(p,2));
                            detected=AvelisLocalMapReader.validSeed(frame.optString("seed",null));
                        }
                        if(!editingSeed && detected!=null && !preferences.contains("manual_seed"))seed.setText(detected);
                        updateSource();
                    });
                });
            }
            host.postDelayed(this,1500);
        }
    };
    AvelisMapSettings(Context context,MinecraftActivity game,ModMenuTheme theme,LinearLayout host){
        this.context=context;this.theme=theme;this.host=host;
        reader=new AvelisLocalMapReader(game.avelisMapRoots());
        preferences=context.getSharedPreferences("avelis_local_map",Context.MODE_PRIVATE);
        host.addView(theme.label(tr("Peta sekitar", "Nearby map"),14,true));
        status=theme.label(tr("Menunggu telemetri lokal…","Waiting for local telemetry…"),10,false);host.addView(status);
        map=new TileMap(context,theme,this::selectTile);
        LinearLayout.LayoutParams mapParams=new LinearLayout.LayoutParams(-1,theme.dp(230));mapParams.setMargins(0,theme.dp(8),0,theme.dp(8));host.addView(map,mapParams);
        selected=theme.label(tr("Ketuk blok atau titik entitas untuk koordinat.", "Tap a block or entity marker for coordinates."),11,false);host.addView(selected);
        button(tr("Salin koordinat pilihan","Copy selected coordinates"),()->{if(!selection.isEmpty())copy(selection);});
        TextView legend=theme.label(tr("Hijau: tanaman · Biru: air · Abu-abu: batu · Titik jingga: entitas · Putih: pemain · Gelap: tidak diketahui. Area 17 × 17, bukan prediksi seed.", "Green: vegetation · Blue: water · Gray: stone · Orange: entity · White: player · Dark: unknown. 17 × 17 observed area, not a seed prediction."),10,false);host.addView(legend);
        host.addView(theme.label(tr("Seed dunia", "World seed"),14,true));
        seedSource=theme.label("",10,false);host.addView(seedSource);
        seed=new EditText(context);seed.setSingleLine(true);seed.setInputType(InputType.TYPE_CLASS_NUMBER|InputType.TYPE_NUMBER_FLAG_SIGNED);
        seed.setTextColor(theme.text);seed.setHintTextColor(theme.secondary);seed.setHint(tr("Masukkan seed jika tidak terdeteksi", "Enter seed if not detected"));
        seed.setBackground(theme.shape(theme.raised,theme.corner,true));seed.setPadding(theme.dp(10),theme.dp(8),theme.dp(10),theme.dp(8));
        seed.setText(preferences.getString("manual_seed",""));host.addView(seed,new LinearLayout.LayoutParams(-1,-2));
        seed.setOnFocusChangeListener((v,focused)->editingSeed=focused);
        LinearLayout controls=new LinearLayout(context);host.addView(controls,new LinearLayout.LayoutParams(-1,-2));
        action(controls,tr("Simpan seed","Save seed"),()->{
            String value=AvelisLocalMapReader.validSeed(seed.getText().toString());
            if(value==null){seed.setError(tr("Seed harus bilangan 64-bit","Enter a signed 64-bit seed"));return;}
            preferences.edit().putString("manual_seed",value).apply();seed.setText(value);updateSource();
        });
        action(controls,tr("Pakai deteksi","Use detected"),()->{preferences.edit().remove("manual_seed").apply();seed.setText(detected==null?"":detected);updateSource();});
        action(controls,tr("Salin","Copy"),()->{String value=AvelisLocalMapReader.validSeed(seed.getText().toString());if(value!=null)copy(value);else seed.setError(tr("Seed belum valid","Invalid seed"));});
        button(tr("Buka Chunkbase Seed Map","Open Chunkbase Seed Map"),()->{
            // Open only the public page; seed remains local until the user pastes it.
            try{game.startActivity(new Intent(Intent.ACTION_VIEW,Uri.parse("https://www.chunkbase.com/apps/seed-map")));}catch(android.content.ActivityNotFoundException e){status.setText(tr("Browser tidak tersedia","No browser available"));}
        });
        host.addView(theme.label(tr("Salin seed, lalu pilih versi Bedrock dan dimensi di Chunkbase. Lokasi struktur adalah prediksi, bukan hasil observasi.", "Copy the seed, then choose Bedrock version and dimension in Chunkbase. Structure locations are predictions, not observed data."),10,false));
        updateSource();
        host.addOnAttachStateChangeListener(new View.OnAttachStateChangeListener(){
            public void onViewAttachedToWindow(View v){executor=Executors.newSingleThreadExecutor();host.removeCallbacks(refresh);host.post(refresh);}
            public void onViewDetachedFromWindow(View v){host.removeCallbacks(refresh);if(executor!=null)executor.shutdownNow();executor=null;fetching=false;}
        });
    }
    private void updateSource(){seedSource.setText(preferences.contains("manual_seed")?tr("Seed manual tersimpan · pastikan cocok dengan dunia ini","Saved manual seed · check it matches this world"):detected!=null?tr("Terdeteksi dari Script API","Detected from Script API"):tr("Seed belum terdeteksi; isi manual","Seed unavailable; enter manually"));}
    private String tr(String id,String en){return "id".equals(context.getResources().getConfiguration().getLocales().get(0).getLanguage())?id:en;}
    private static int floor(JSONArray a,int i){return (int)Math.floor(a.optDouble(i,0));}
    private void selectTile(String label,String coordinates){selected.setText(label);selection=coordinates;}
    private void copy(String value){ClipboardManager clipboard=(ClipboardManager)context.getSystemService(Context.CLIPBOARD_SERVICE);if(clipboard!=null)clipboard.setPrimaryClip(ClipData.newPlainText("AvelisMC",value));}
    private void button(String title,Runnable click){TextView v=theme.label(title,11,false);theme.button(v,false);v.setGravity(Gravity.CENTER);LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(-1,-2);p.setMargins(0,theme.dp(5),0,theme.dp(5));host.addView(v,p);v.setOnClickListener(x->click.run());}
    private void action(LinearLayout row,String title,Runnable click){TextView v=theme.label(title,11,false);theme.button(v,false);v.setGravity(Gravity.CENTER);LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(0,-2,1);p.setMarginEnd(theme.dp(4));row.addView(v,p);v.setOnClickListener(x->click.run());}
    private interface Selection{void choose(String label,String coordinates);}
    private static final class TileMap extends View{
        final Paint paint=new Paint(Paint.ANTI_ALIAS_FLAG);final Selection selection;final ModMenuTheme theme;
        JSONObject frame;float left,top,cell;int picked=-1;
        TileMap(Context c,ModMenuTheme t,Selection s){super(c);theme=t;selection=s;setContentDescription("Observed Minecraft map; tap a tile");setBackground(t.shape(t.raised,t.corner,true));}
        void setFrame(JSONObject f){frame=f;if(f==null)picked=-1;invalidate();}
        int color(String id){if(id.contains("water"))return 0xff4e84ab;if(id.contains("lava"))return 0xffc86f35;if(id.contains("grass")||id.contains("leaves")||id.contains("moss")||id.contains("crop"))return 0xff648555;if(id.contains("sand"))return 0xffc0b17e;if(id.contains("wood")||id.contains("log")||id.contains("dirt")||id.contains("planks"))return 0xff947654;if(id.contains("snow")||id.contains("ice"))return 0xffc9d8dc;if(id.contains("stone")||id.contains("ore")||id.contains("deepslate"))return 0xff85888b;return 0xff777d76;}
        @Override protected void onDraw(Canvas c){
            super.onDraw(c);if(frame==null){paint.setColor(theme.secondary);paint.setTextSize(theme.dp(12));paint.setTextAlign(Paint.Align.CENTER);c.drawText("—",getWidth()/2f,getHeight()/2f,paint);return;}
            JSONArray cells=frame.optJSONArray("cells"),pal=frame.optJSONArray("palette"),origin=frame.optJSONArray("origin"),pos=frame.optJSONArray("position");
            if(cells==null||pal==null||origin==null||pos==null)return;
            cell=(Math.min(getWidth(),getHeight())-theme.dp(12))/17f;if(cell<=0)return;
            left=(getWidth()-17*cell)/2;top=(getHeight()-17*cell)/2;
            for(int z=0;z<17;z++)for(int x=0;x<17;x++){
                int index=z*17+x,n=cells.optInt(index,-1);float xx=left+x*cell,yy=top+z*cell;
                paint.setColor(n<0||n>=pal.length()?0xff292d30:color(pal.optString(n)));
                c.drawRect(xx,yy,xx+cell-.7f,yy+cell-.7f,paint);
                if(Math.floorMod(origin.optInt(0)+x,16)==0){paint.setColor(0xffd4d8dc);paint.setStrokeWidth(1.5f);c.drawLine(xx,yy,xx,yy+cell,paint);}
                if(Math.floorMod(origin.optInt(1)+z,16)==0){paint.setColor(0xffd4d8dc);paint.setStrokeWidth(1.5f);c.drawLine(xx,yy,xx+cell,yy,paint);}
                if(index==picked){paint.setColor(Color.WHITE);paint.setStyle(Paint.Style.STROKE);paint.setStrokeWidth(2f);c.drawRect(xx,yy,xx+cell,yy+cell,paint);paint.setStyle(Paint.Style.FILL);}
            }
            JSONArray entities=frame.optJSONArray("entities");
            if(entities!=null)for(int i=0;i<Math.min(entities.length(),12);i++){JSONArray e=entities.optJSONArray(i);if(e==null||e.length()<4)continue;float x=(float)(e.optDouble(1)-origin.optInt(0)),z=(float)(e.optDouble(3)-origin.optInt(1));if(x>=0&&z>=0&&x<17&&z<17){paint.setColor(0xfff0a45b);c.drawCircle(left+x*cell,top+z*cell,Math.max(2,cell*.26f),paint);}}
            paint.setColor(Color.WHITE);c.drawCircle(left+(float)(pos.optDouble(0)-origin.optInt(0))*cell,top+(float)(pos.optDouble(2)-origin.optInt(1))*cell,Math.max(3,cell*.32f),paint);
        }
        @Override public boolean onTouchEvent(MotionEvent event){
            if(frame==null)return false;if(event.getActionMasked()==MotionEvent.ACTION_DOWN)return true;if(event.getActionMasked()!=MotionEvent.ACTION_UP)return true;
            int index=AvelisLocalMapReader.indexAt(event.getX(),event.getY(),left,top,cell,17);if(index<0)return true;
            JSONArray origin=frame.optJSONArray("origin"),heights=frame.optJSONArray("heights"),cells=frame.optJSONArray("cells"),pal=frame.optJSONArray("palette");
            if(origin==null||heights==null||cells==null||pal==null)return true;
            int x=origin.optInt(0)+index%17,y=heights.optInt(index),z=origin.optInt(1)+index/17;
            JSONArray entities=frame.optJSONArray("entities");if(entities!=null)for(int i=0;i<Math.min(entities.length(),12);i++){JSONArray e=entities.optJSONArray(i);if(e==null||e.length()<4)continue;if((int)Math.floor(e.optDouble(1))==x&&(int)Math.floor(e.optDouble(3))==z){y=(int)Math.floor(e.optDouble(2));String xyz=x+" "+y+" "+z;selection.choose(e.optString(0).replace("minecraft:","")+" · "+xyz,xyz);picked=index;invalidate();performClick();return true;}}
            int id=cells.optInt(index,-1);String xyz=x+" "+y+" "+z;
            selection.choose((id<0?"Unknown":pal.optString(id).replace("minecraft:",""))+" · "+xyz+" · Chunk "+Math.floorDiv(x,16)+", "+Math.floorDiv(z,16),xyz);
            picked=index;invalidate();performClick();return true;
        }
        @Override public boolean performClick(){super.performClick();return true;}
    }
}
