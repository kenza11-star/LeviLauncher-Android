package org.levimc.launcher.core.mods.inbuilt.overlay;

import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.RectF;
import android.text.InputType;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.widget.ArrayAdapter;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.Spinner;
import android.widget.TextView;
import org.json.JSONArray;
import org.json.JSONObject;
import org.levimc.launcher.core.minecraft.AvelisLocalMapReader;
import org.levimc.launcher.core.minecraft.AvelisSeedMapGeometry;
import org.levimc.launcher.core.minecraft.MinecraftActivity;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.URL;
import javax.net.ssl.HttpsURLConnection;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** In-game prediction view. No request until the player explicitly submits a query. */
final class AvelisSeedMapSettings {
    private static final String BASE="https://api.mineseedfinder.com";
    private static final int SIZE=100;
    private static final String[] NAMES={"All supported","Village","Ancient City","Trial Chambers","Mineshaft","Woodland Mansion","Pillager Outpost","Ruined Portal","Desert Pyramid","Jungle Temple","Ocean Monument","Shipwreck","Buried Treasure","Trail Ruins","Ocean Ruin","Igloo","Swamp Hut"};
    private static final String[] TYPES={"1,2,3,4,5,6,7,8,9,10,11,13,14,15,23,24","5","13","24","15","9","10","11","1","2","8","7","14","23","6","4","3"};
    private final Context context;
    private final ModMenuTheme theme;
    private final LinearLayout host, resultList;
    private final EditText seed,x,z;
    private final Spinner zoom, structures;
    private final TextView status, selected, search;
    private final PredictionView map;
    private final AvelisLocalMapReader local;
    private ExecutorService worker;
    private int generation=0;
    private String selectedCoordinates="";
    AvelisSeedMapSettings(Context context,MinecraftActivity game,ModMenuTheme theme,LinearLayout host){
        this.context=context;this.theme=theme;this.host=host;
        local=new AvelisLocalMapReader(game.avelisMapRoots());
        host.addView(theme.label("Bedrock Seed Map",14,true));
        host.addView(theme.label(tr("Prediksi biome dan struktur Overworld, termasuk area belum dijelajahi. Hasil tidak menjamin struktur benar-benar muncul.",
            "Overworld biome and structure predictions, including unexplored areas. Structure generation is not guaranteed."),10,false));
        seed=field(tr("Seed dunia","World seed"),context.getSharedPreferences("avelis_local_map",Context.MODE_PRIVATE).getString("manual_seed",""));
        LinearLayout coords=new LinearLayout(context);host.addView(coords);
        x=coordinate(coords,"X","0");z=coordinate(coords,"Z","0");
        button(host,tr("Gunakan posisi & seed dunia saat ini","Use current world position and seed"),this::useLocal);
        host.addView(theme.label(tr("Skala peta","Map scale"),11,true));
        zoom=spinner(new String[]{"4 blocks/pixel · 400 blocks","8 blocks/pixel · 800 blocks","16 blocks/pixel · 1600 blocks"});
        zoom.setSelection(2);
        host.addView(theme.label(tr("Filter struktur","Structure filter"),11,true));
        structures=spinner(NAMES);
        host.addView(theme.label(tr("Sumber: MineSeedFinder. Saat menekan Cari, seed dan X/Z dikirim ke penyedia eksternal. Token MCP tidak dikirim. Versi Bedrock spesifik tidak didukung oleh API ini; hasil menggunakan model provider.",
            "Source: MineSeedFinder. Search sends the seed and X/Z to this external provider. MCP tokens are never sent. The API does not select a specific Bedrock version; predictions use its model."),10,false));
        search=button(host,tr("Cari & buat peta","Search & generate map"),this::query);
        status=theme.label(tr("Belum ada hasil","No results yet"),10,false);host.addView(status);
        selected=theme.label(tr("Ketuk peta untuk koordinat X/Z.","Tap the map for X/Z coordinates."),11,false);
        map=new PredictionView(context,theme,(label,coordinates)->{selected.setText(label);selectedCoordinates=coordinates;});
        LinearLayout.LayoutParams mp=new LinearLayout.LayoutParams(-1,theme.dp(280));mp.setMargins(0,theme.dp(6),0,theme.dp(6));host.addView(map,mp);
        LinearLayout nav=new LinearLayout(context);host.addView(nav);
        navButton(nav,"←",()->shift(-1,0));navButton(nav,"↑",()->shift(0,-1));navButton(nav,"↓",()->shift(0,1));navButton(nav,"→",()->shift(1,0));
        host.addView(selected);
        button(host,tr("Salin koordinat","Copy coordinates"),()->{if(!selectedCoordinates.isEmpty()){ClipboardManager c=(ClipboardManager)context.getSystemService(Context.CLIPBOARD_SERVICE);if(c!=null)c.setPrimaryClip(ClipData.newPlainText("Minecraft X Z",selectedCoordinates));}});
        host.addView(theme.label(tr("Struktur terdekat","Nearby structures"),12,true));
        resultList=new LinearLayout(context);resultList.setOrientation(LinearLayout.VERTICAL);host.addView(resultList);
        host.addOnAttachStateChangeListener(new View.OnAttachStateChangeListener(){
            public void onViewAttachedToWindow(View v){worker=Executors.newSingleThreadExecutor();search.setEnabled(true);}
            public void onViewDetachedFromWindow(View v){generation++;if(worker!=null)worker.shutdownNow();worker=null;}
        });
    }
    private String tr(String id,String en){return "id".equals(context.getResources().getConfiguration().getLocales().get(0).getLanguage())?id:en;}
    private EditText input(String value){
        EditText e=new EditText(context);e.setSingleLine(true);e.setInputType(InputType.TYPE_CLASS_NUMBER|InputType.TYPE_NUMBER_FLAG_SIGNED);
        e.setTextColor(theme.text);e.setHintTextColor(theme.secondary);e.setText(value);
        e.setBackground(theme.shape(theme.raised,theme.corner,true));e.setPadding(theme.dp(8),theme.dp(6),theme.dp(8),theme.dp(6));return e;
    }
    private EditText field(String label,String value){host.addView(theme.label(label,11,true));EditText e=input(value);host.addView(e,new LinearLayout.LayoutParams(-1,-2));return e;}
    private EditText coordinate(LinearLayout row,String label,String value){LinearLayout column=new LinearLayout(context);column.setOrientation(LinearLayout.VERTICAL);LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(0,-2,1);p.setMarginEnd(theme.dp(4));row.addView(column,p);column.addView(theme.label(label,11,true));EditText e=input(value);column.addView(e);return e;}
    private Spinner spinner(String[] values){Spinner s=new Spinner(context);ArrayAdapter<String> a=new ArrayAdapter<>(context,android.R.layout.simple_spinner_item,values);a.setDropDownViewResource(android.R.layout.simple_spinner_dropdown_item);s.setAdapter(a);host.addView(s,new LinearLayout.LayoutParams(-1,theme.dp(42)));return s;}
    private TextView button(LinearLayout parent,String title,Runnable action){TextView t=theme.label(title,11,false);theme.button(t,false);t.setGravity(Gravity.CENTER);LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(-1,-2);p.setMargins(0,theme.dp(4),0,theme.dp(4));parent.addView(t,p);t.setOnClickListener(v->action.run());return t;}
    private void navButton(LinearLayout row,String title,Runnable action){TextView t=theme.label(title,14,true);theme.button(t,false);t.setGravity(Gravity.CENTER);row.addView(t,new LinearLayout.LayoutParams(0,theme.dp(38),1));t.setOnClickListener(v->action.run());}
    private int scale(){return 4<<zoom.getSelectedItemPosition();}
    private int coord(EditText v){int n=Integer.parseInt(v.getText().toString().trim());if(Math.abs((long)n)>29999000L)throw new IllegalArgumentException("Coordinate outside supported range");return n;}
    private void shift(int dx,int dz){try{x.setText(Integer.toString(Math.addExact(coord(x),dx*SIZE*scale()/2)));z.setText(Integer.toString(Math.addExact(coord(z),dz*SIZE*scale()/2)));status.setText(tr("Pusat diubah. Tekan Cari untuk memuat.","Center changed. Search to load."));}catch(RuntimeException ignored){status.setText("Invalid coordinates");}}
    private void useLocal(){
        if(worker==null||!search.isEnabled())return;
        final int request=++generation;
        search.setEnabled(false);
        worker.execute(()->{
            JSONObject f=local.read();host.post(()->{
                if(request!=generation||!host.isAttachedToWindow())return;
                search.setEnabled(true);
                if(f==null){status.setText(tr("Telemetri lokal tidak tersedia.","Local telemetry unavailable."));return;}
                JSONArray pos=f.optJSONArray("position");
                if(pos!=null){x.setText(Integer.toString((int)Math.floor(pos.optDouble(0))));z.setText(Integer.toString((int)Math.floor(pos.optDouble(2))));}
                String detected=AvelisLocalMapReader.validSeed(f.optString("seed",null));
                if(detected!=null)seed.setText(detected);
                status.setText(detected!=null?tr("Seed & posisi terisi; tekan Cari.","Seed and position filled; press Search."):tr("Posisi terisi; masukkan seed manual.","Position filled; enter seed manually."));
            });
        });
    }
    private void query(){
        if(worker==null||!search.isEnabled())return;
        String value=AvelisLocalMapReader.validSeed(seed.getText().toString());
        if(value==null){seed.setError("Signed 64-bit seed required");return;}
        final int cx,cz;try{cx=coord(x);cz=coord(z);}catch(RuntimeException ex){status.setText("Invalid X/Z coordinates");return;}
        final int step=scale(),request=++generation;
        final String types=TYPES[structures.getSelectedItemPosition()];
        context.getSharedPreferences("avelis_local_map",Context.MODE_PRIVATE).edit().putString("manual_seed",value).apply();
        search.setEnabled(false);status.setText(tr("Meminta prediksi…","Requesting predictions…"));
        map.setData(null,new ArrayList<>(),cx,cz,step);resultList.removeAllViews();selectedCoordinates="";selected.setText("X/Z —");
        worker.execute(()->{
            try{
                String args="?seed="+value+"&x="+cx+"&z="+cz;
                byte[] bytes=get("/GetBiomes"+args+"&size="+SIZE+"&scale="+step+"&outputformat=image",262144);
                BitmapFactory.Options opts=new BitmapFactory.Options();opts.inJustDecodeBounds=true;BitmapFactory.decodeByteArray(bytes,0,bytes.length,opts);
                if(opts.outWidth!=SIZE||opts.outHeight!=SIZE)throw new IOException("Unexpected biome image dimensions");
                Bitmap bitmap=BitmapFactory.decodeByteArray(bytes,0,bytes.length);
                if(bitmap==null)throw new IOException("Invalid biome image");
                List<Pin> pins=new ArrayList<>();String warning="";
                try{
                    JSONObject response=new JSONObject(new String(get("/GetStructures/bedrock"+args+"&radius="+(SIZE*step/32)+"&max=100&types="+types,262144),StandardCharsets.UTF_8));
                    JSONArray arr=response.getJSONArray("results");
                    for(int i=0;i<Math.min(arr.length(),100);i++){JSONObject v=arr.optJSONObject(i);if(v==null||!v.has("x")||!v.has("z"))continue;String name=v.optString("name","").trim();if(name.isEmpty()||name.length()>64)continue;pins.add(new Pin(name,v.getInt("x"),v.getInt("z")));}
                }catch(Exception ex){warning=tr(" · Struktur tidak tersedia"," · Structures unavailable");}
                final String message=tr("Prediksi biome · ","Predicted biomes · ")+pins.size()+tr(" struktur kandidat"," candidate structures")+warning;
                host.post(()->{if(request!=generation||!host.isAttachedToWindow())return;map.setData(bitmap,pins,cx,cz,step);status.setText(message);search.setEnabled(true);for(Pin pin:pins){TextView t=theme.label(pin.name.replace('_',' ')+" · "+pin.x+", "+pin.z,11,false);t.setPadding(0,theme.dp(5),0,theme.dp(5));resultList.addView(t);t.setOnClickListener(v->{selectedCoordinates=pin.x+" "+pin.z;selected.setText(pin.name+" · X "+pin.x+" Z "+pin.z+" · predicted");map.highlight(pin);});}});
            }catch(Exception ex){host.post(()->{if(request==generation&&host.isAttachedToWindow()){status.setText(tr("Peta tidak tersedia. Periksa internet atau coba lagi.","Map unavailable. Check internet or retry."));search.setEnabled(true);}});}
        });
    }
    private static byte[] get(String path,int limit)throws IOException{
        HttpsURLConnection c=(HttpsURLConnection)new URL(BASE+path).openConnection();
        c.setInstanceFollowRedirects(false);c.setConnectTimeout(12000);c.setReadTimeout(20000);
        try{if(c.getResponseCode()!=200)throw new IOException("Prediction service HTTP "+c.getResponseCode());
            try(InputStream input=c.getInputStream();ByteArrayOutputStream out=new ByteArrayOutputStream()){
                byte[] buffer=new byte[8192];int n;while((n=input.read(buffer))!=-1){if(out.size()+n>limit)throw new IOException("Response too large");out.write(buffer,0,n);}return out.toByteArray();
            }
        }finally{c.disconnect();}
    }
    private static final class Pin{final String name;final int x,z;Pin(String name,int x,int z){this.name=name;this.x=x;this.z=z;}}
    private interface Select{void choose(String label,String coords);}
    private static final class PredictionView extends View{
        private final Paint p=new Paint();private final ModMenuTheme theme;private final Select select;
        private Bitmap bitmap;private List<Pin> pins=new ArrayList<>();private int cx,cz,step;private float left,top,cell;private Pin chosen;
        PredictionView(Context c,ModMenuTheme t,Select s){super(c);theme=t;select=s;setBackground(t.shape(t.raised,t.corner,true));setContentDescription("Predicted Bedrock biome map");}
        void setData(Bitmap b,List<Pin> v,int x,int z,int step){bitmap=b;pins=v;cx=x;cz=z;this.step=step;chosen=null;invalidate();}
        void highlight(Pin pin){chosen=pin;invalidate();}
        private float px(int x){return left+(float)AvelisSeedMapGeometry.pixel(cx,x,SIZE,step)*cell;}
        private float pz(int z){return top+(float)AvelisSeedMapGeometry.pixel(cz,z,SIZE,step)*cell;}
        protected void onDraw(Canvas c){super.onDraw(c);if(bitmap==null)return;cell=(Math.min(getWidth(),getHeight())-theme.dp(12))/(float)SIZE;if(cell<=0)return;left=(getWidth()-cell*SIZE)/2;top=(getHeight()-cell*SIZE)/2;
            RectF bounds=new RectF(left,top,left+SIZE*cell,top+SIZE*cell);p.setFilterBitmap(false);c.drawBitmap(bitmap,null,bounds,p);
            c.save();c.clipRect(bounds);p.setAntiAlias(true);
            for(Pin pin:pins){float x=px(pin.x),z=pz(pin.z);if(!bounds.contains(x,z))continue;p.setColor(0xff202124);c.drawCircle(x,z,theme.dp(5),p);p.setColor(pin==chosen?0xffffffff:0xffffc35a);c.drawCircle(x,z,theme.dp(3.5f),p);}
            p.setColor(0xffffffff);p.setStrokeWidth(theme.dp(1));float x=px(cx),z=pz(cz);c.drawLine(x-theme.dp(5),z,x+theme.dp(5),z,p);c.drawLine(x,z-theme.dp(5),x,z+theme.dp(5),p);c.restore();}
        public boolean onTouchEvent(MotionEvent e){if(bitmap==null||cell<=0)return false;if(e.getActionMasked()==MotionEvent.ACTION_DOWN)return true;if(e.getActionMasked()!=MotionEvent.ACTION_UP)return true;
            float x=e.getX(),z=e.getY();if(x<left||z<top||x>=left+SIZE*cell||z>=top+SIZE*cell)return true;Pin nearest=null;double best=theme.dp(13);
            for(Pin pin:pins){double d=Math.hypot(px(pin.x)-x,pz(pin.z)-z);if(d<best){best=d;nearest=pin;}}
            if(nearest!=null){chosen=nearest;select.choose(nearest.name+" · X "+nearest.x+" Z "+nearest.z+" · predicted",nearest.x+" "+nearest.z);}
            else{long bx=AvelisSeedMapGeometry.sample(cx,(int)((x-left)/cell),SIZE,step),bz=AvelisSeedMapGeometry.sample(cz,(int)((z-top)/cell),SIZE,step);chosen=null;select.choose("X "+bx+" Z "+bz+" · sampled biome",bx+" "+bz);}
            invalidate();performClick();return true;}
        public boolean performClick(){super.performClick();return true;}
    }
}
