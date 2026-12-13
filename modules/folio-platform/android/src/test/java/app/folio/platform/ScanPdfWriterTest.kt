package app.folio.platform

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.ByteArrayOutputStream

class ScanPdfWriterTest {
  @Test
  fun writesOrderedJpegsAndByteAccurateCrossReferences() {
    val target = ByteArrayOutputStream()
    val portrait = imagePayload(0x31)
    val landscape = imagePayload(0x32)
    val writer = ScanPdfWriter(target, 2)
    writer.addPage(30, 40, portrait)
    writer.addPage(40, 20, landscape)
    writer.finish()

    val pdf = target.toByteArray()
    val text = pdf.toString(Charsets.ISO_8859_1)
    assertTrue(text.startsWith("%PDF-1.4\n"))
    assertTrue(text.contains("/Count 2 /Kids [3 0 R 6 0 R]"))
    assertTrue(text.contains("/MediaBox [0 0 632 842]"))
    assertTrue(text.contains("/MediaBox [0 0 842 421]"))

    val streams = Regex("/Filter /DCTDecode /Length (\\d+) >>\nstream\n").findAll(text).toList()
    assertEquals(2, streams.size)
    streams.zip(listOf(portrait, landscape)).forEach { (stream, image) ->
      val start = stream.range.last + 1
      val length = stream.groupValues[1].toInt()
      assertArrayEquals(image.toByteArray(), pdf.copyOfRange(start, start + length))
      assertTrue(text.startsWith("\nendstream", start + length))
    }

    val xref = text.substringAfterLast("startxref\n").substringBefore('\n').toInt()
    val entries = text.substring(xref).lineSequence().takeWhile { it != "trailer" }.toList()
    assertEquals(listOf("xref", "0 9", "0000000000 65535 f "), entries.take(3))
    assertEquals(8, entries.drop(3).size)
    entries.drop(3).forEachIndexed { index, entry ->
      assertEquals(20, entry.length + 1)
      val offset = entry.substringBefore(' ').toInt()
      assertTrue(text.startsWith("${index + 1} 0 obj\n", offset))
    }
  }

  private fun imagePayload(marker: Int) = ByteArrayOutputStream().apply {
    // The writer copies opaque bytes. Exercise binary values and embedded newlines.
    for (value in listOf(0xff, 0xd8, 0, 10, marker, 0xff, 0xd9)) write(value)
  }
}
