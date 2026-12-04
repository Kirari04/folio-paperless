package app.folio.platform

import java.io.ByteArrayOutputStream
import java.io.DataOutputStream
import java.io.OutputStream
import kotlin.math.roundToInt

private const val PDF_LONG_EDGE_POINTS = 842
private const val OBJECTS_PER_PAGE = 3
private const val FIRST_PAGE_OBJECT = 3

/**
 * Writes a PDF 1.4 with one JPEG per page. PdfDocument retains the recorded
 * bitmaps until export. Writing each image here keeps memory independent of
 * the page count, apart from the small table of PDF object offsets.
 */
internal class ScanPdfWriter(stream: OutputStream, private val pageCount: Int) {
  private val output = DataOutputStream(stream)
  private val offsets = IntArray(FIRST_PAGE_OBJECT + pageCount * OBJECTS_PER_PAGE)
  private var nextPage = 0

  init {
    output.writeBytes("%PDF-1.4\n%âãÏÓ\n")
    startObject(1)
    output.writeBytes("<< /Type /Catalog /Pages 2 0 R >>\nendobj\n")
    startObject(2)
    val pages = (0 until pageCount).joinToString(" ") { "${pageObject(it)} 0 R" }
    output.writeBytes("<< /Type /Pages /Count $pageCount /Kids [$pages] >>\nendobj\n")
  }

  fun addPage(pixelWidth: Int, pixelHeight: Int, jpeg: ByteArrayOutputStream) {
    check(nextPage < pageCount)
    val scale = PDF_LONG_EDGE_POINTS.toDouble() / maxOf(pixelWidth, pixelHeight)
    val width = (pixelWidth * scale).roundToInt().coerceAtLeast(1)
    val height = (pixelHeight * scale).roundToInt().coerceAtLeast(1)
    val page = pageObject(nextPage)
    val contents = page + 1
    val image = page + 2

    startObject(page)
    output.writeBytes(
      "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 $width $height] " +
        "/Resources << /XObject << /Photo $image 0 R >> >> /Contents $contents 0 R >>\nendobj\n",
    )

    val paint = "q\n$width 0 0 $height 0 0 cm\n/Photo Do\nQ\n"
    startObject(contents)
    output.writeBytes("<< /Length ${paint.length} >>\nstream\n${paint}endstream\nendobj\n")

    startObject(image)
    output.writeBytes(
      "<< /Type /XObject /Subtype /Image /Width $pixelWidth /Height $pixelHeight " +
        "/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.size()} >>\nstream\n",
    )
    jpeg.writeTo(output)
    output.writeBytes("\nendstream\nendobj\n")
    nextPage++
  }

  fun finish() {
    check(nextPage == pageCount)
    val xref = output.size()
    output.writeBytes("xref\n0 ${offsets.size}\n0000000000 65535 f \n")
    for (id in 1 until offsets.size) {
      output.writeBytes("${offsets[id].toString().padStart(10, '0')} 00000 n \n")
    }
    output.writeBytes("trailer\n<< /Size ${offsets.size} /Root 1 0 R >>\nstartxref\n$xref\n%%EOF\n")
  }

  private fun pageObject(index: Int) = FIRST_PAGE_OBJECT + index * OBJECTS_PER_PAGE

  private fun startObject(id: Int) {
    offsets[id] = output.size()
    output.writeBytes("$id 0 obj\n")
  }
}
