package org.levimc.launcher.core.minecraft;

import android.content.Context;
import android.content.SharedPreferences;

/** The setting is applied before gameplay, never while renderer code is executing. */
public final class AvelisFullbright {
    private static final String PREFS = "avelis_fullbright";
    private static volatile int status = 0;
    private static SharedPreferences prefs(Context context) {
        return context.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }
    public static int desired(Context context) {
        return Math.max(0, Math.min(100, prefs(context).getInt("strength", 0)));
    }
    public static boolean save(Context context, int strength) {
        if (strength < 0 || strength > 100) return false;
        return prefs(context).edit().putInt("strength", strength).commit();
    }
    public static synchronized int prepare(Context context) {
        int strength = desired(context);
        if (strength == 0) return status;
        if (status == 1) return status;
        try {
            System.loadLibrary("avelis_fullbright");
            status = nativePrepare(strength);
        } catch (LinkageError | RuntimeException error) {
            status = -2;
        }
        return status;
    }
    public static int status() { return status; }
    private static native int nativePrepare(int strength);
    private AvelisFullbright() {}
}
