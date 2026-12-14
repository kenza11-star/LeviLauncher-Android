package org.levimc.launcher.core.minecraft;

import org.json.JSONObject;
import java.io.File;
import java.io.RandomAccessFile;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;

/** Local-only reader. Never forwarded through the MCP relay. */
public final class AvelisLocalMapReader {
    private static final String MARK = "AVELIS_LOCAL_V1:";
    private final File[] roots;
    private JSONObject latest;
    private final long started = System.currentTimeMillis();
    public AvelisLocalMapReader(File[] roots) { this.roots = roots.clone(); }
    public synchronized JSONObject read() {
        long now = System.currentTimeMillis();
        List<File> files = new ArrayList<>();
        for (File root : roots) for (String name : new String[]{"logs", "logging"}) {
            File dir = new File(root, "games/com.mojang/" + name);
            File[] found = dir.listFiles(f -> f.isFile() && !java.nio.file.Files.isSymbolicLink(f.toPath()) && f.getName().toLowerCase(java.util.Locale.ROOT).endsWith(".log"));
            if (found != null) java.util.Collections.addAll(files, found);
        }
        files.sort(Comparator.comparingLong(File::lastModified).reversed());
        for (int i=0; i<Math.min(3,files.size()); i++) {
            try (RandomAccessFile in = new RandomAccessFile(files.get(i),"r")) {
                int len = (int)Math.min(in.length(),65536);
                byte[] bytes = new byte[len];
                in.seek(in.length()-len); in.readFully(bytes);
                String[] lines = new String(bytes,StandardCharsets.UTF_8).split("\\r?\\n");
                for (int j=lines.length-1;j>=0;j--) {
                    int mark=lines[j].indexOf(MARK);
                    if (mark<0) continue;
                    String raw=lines[j].substring(mark+MARK.length()).trim();
                    if(raw.length()>16000) continue;
                    try {
                        JSONObject frame=new JSONObject(raw);long t=frame.optLong("t");
                        if(frame.optInt("v")==1 && t>=started-8000 && now-t>=-1000 && now-t<=8000 &&
                            frame.optInt("size")==17 && frame.optJSONArray("cells")!=null && frame.optJSONArray("cells").length()==289 &&
                            frame.optJSONArray("heights")!=null && frame.optJSONArray("heights").length()==289 &&
                            frame.optJSONArray("palette")!=null && frame.optJSONArray("origin")!=null && frame.optJSONArray("origin").length()==2 &&
                            frame.optJSONArray("position")!=null && frame.optJSONArray("position").length()==3 &&
                            (latest==null || t>=latest.optLong("t"))) latest=frame;
                    } catch (Exception ignored) {}
                }
            } catch (Exception ignored) {}
        }
        return latest!=null && now-latest.optLong("t")<=8000 && now-latest.optLong("t")>=-1000 ? latest : null;
    }
    public static String validSeed(String value) {
        if(value==null) return null;
        try { return Long.toString(Long.parseLong(value.trim())); } catch (NumberFormatException ex) { return null; }
    }
    public static int indexAt(float x,float y,float left,float top,float cell,int size) {
        if(!(cell>0)||size<=0||!Float.isFinite(x)||!Float.isFinite(y)||x<left||y<top) return -1;
        int col=(int)Math.floor((x-left)/cell),row=(int)Math.floor((y-top)/cell);
        return col>=0&&row>=0&&col<size&&row<size?row*size+col:-1;
    }
}
