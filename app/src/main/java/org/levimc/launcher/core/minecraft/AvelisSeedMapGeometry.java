package org.levimc.launcher.core.minecraft;

/** Coordinates refer to the centers of sampled biome pixels, not terrain height. */
public final class AvelisSeedMapGeometry {
    private AvelisSeedMapGeometry() {}
    public static long sample(int center, int pixel, int size, int scale) {
        if (size <= 0 || pixel < 0 || pixel >= size || (scale != 4 && scale != 8 && scale != 16))
            throw new IllegalArgumentException("Invalid biome sample");
        return (long) center + (long) (pixel - size / 2) * scale;
    }
    public static double pixel(int center, int block, int size, int scale) {
        return ((double) block - center) / scale + size / 2 + 0.5;
    }
}
