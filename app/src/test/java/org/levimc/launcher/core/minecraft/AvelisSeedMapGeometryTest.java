package org.levimc.launcher.core.minecraft;
import org.junit.Test;
import static org.junit.Assert.*;
public class AvelisSeedMapGeometryTest {
 @Test public void centeredAndNegativeCoordinates(){assertEquals(-800L,AvelisSeedMapGeometry.sample(0,0,100,16));assertEquals(-123L,AvelisSeedMapGeometry.sample(-123,50,100,16));assertEquals(784L,AvelisSeedMapGeometry.sample(0,99,100,16));}
 @Test public void inverseMatchesPixelCenter(){for(int i=0;i<100;i++){int x=(int)AvelisSeedMapGeometry.sample(-155,i,100,8);assertEquals(i+0.5,AvelisSeedMapGeometry.pixel(-155,x,100,8),0.00001);}}
 @Test(expected=IllegalArgumentException.class) public void invalidPixel(){AvelisSeedMapGeometry.sample(0,100,100,4);}
}
