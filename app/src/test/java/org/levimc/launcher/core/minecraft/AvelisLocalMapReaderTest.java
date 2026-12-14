package org.levimc.launcher.core.minecraft;
import org.junit.Test;
import static org.junit.Assert.*;
public class AvelisLocalMapReaderTest {
 @Test public void seedPreservesAll64Bits(){assertEquals("-9223372036854775808",AvelisLocalMapReader.validSeed("-9223372036854775808"));assertEquals("9223372036854775807",AvelisLocalMapReader.validSeed("9223372036854775807"));assertNull(AvelisLocalMapReader.validSeed("9223372036854775808"));assertNull(AvelisLocalMapReader.validSeed("world"));}
 @Test public void tapIndexRejectsOutsideMap(){assertEquals(0,AvelisLocalMapReader.indexAt(10,20,10,20,5,17));assertEquals(288,AvelisLocalMapReader.indexAt(94,104,10,20,5,17));assertEquals(-1,AvelisLocalMapReader.indexAt(95,104,10,20,5,17));assertEquals(-1,AvelisLocalMapReader.indexAt(9,20,10,20,5,17));}
}
