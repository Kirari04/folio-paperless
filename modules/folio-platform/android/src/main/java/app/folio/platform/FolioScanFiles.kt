package app.folio.platform

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.pdf.PdfDocument
import android.net.Uri
import java.io.File
import kotlin.math.hypot
import kotlin.math.roundToInt

internal const val MAX_SCAN_PAGES = 20
private const val MAX_PAGE_EDGE = 2400
private const val PDF_LONG_EDGE_POINTS = 842

internal class FolioScanFiles(private val cacheDir: File) {
  private val photoPaint = Paint(Paint.FILTER_BITMAP_FLAG)

  fun editPage(uri: String, corners: List<Double>, turns: Int): String {
    require(turns in 0..3)
    require(corners.size == 8 && corners.all { it in 0.0..1.0 })
    // Every consecutive turn must have the same sign, including at the
    // closing edge. Reject crossed, concave and nearly collinear corners.
    require((0..3).all { index ->
      val a = index * 2
      val b = (a + 2) % 8
      val c = (a + 4) % 8
      (corners[b] - corners[a]) * (corners[c + 1] - corners[b + 1]) -
        (corners[b + 1] - corners[a + 1]) * (corners[c] - corners[b]) > 0.0001
    })

    val source = readBitmap(uri)
    try {
      val points = FloatArray(8) { index ->
        (corners[index] * if (index % 2 == 0) source.width else source.height).toFloat()
      }
      fun length(a: Int, b: Int) =
        hypot(points[a] - points[b], points[a + 1] - points[b + 1])

      val width = maxOf(length(0, 2), length(6, 4))
      val height = maxOf(length(0, 6), length(2, 4))
      val scale = minOf(1f, MAX_PAGE_EDGE / maxOf(width, height))
      val pageWidth = (width * scale).roundToInt()
      val pageHeight = (height * scale).roundToInt()
      require(pageWidth > 1 && pageHeight > 1)

      val outputWidth = if (turns % 2 == 0) pageWidth else pageHeight
      val outputHeight = if (turns % 2 == 0) pageHeight else pageWidth
      val w = outputWidth.toFloat()
      val h = outputHeight.toFloat()
      val rectangle = floatArrayOf(0f, 0f, w, 0f, w, h, 0f, h)
      val destination = FloatArray(8) { rectangle[(it + turns * 2) % 8] }
      val matrix = Matrix()
      check(matrix.setPolyToPoly(points, 0, destination, 0, 4))

      val output = Bitmap.createBitmap(outputWidth, outputHeight, Bitmap.Config.ARGB_8888)
      try {
        Canvas(output).apply {
          drawColor(Color.WHITE)
          drawBitmap(source, matrix, photoPaint)
        }
        return writeTempFile(".jpg") { file ->
          file.outputStream().use { check(output.compress(Bitmap.CompressFormat.JPEG, 92, it)) }
        }
      } finally {
        output.recycle()
      }
    } finally {
      source.recycle()
    }
  }

  fun createPdf(uris: List<String>): String {
    require(uris.size in 1..MAX_SCAN_PAGES)
    return writeTempFile(".pdf") { file ->
      val document = PdfDocument()
      try {
        uris.forEachIndexed { index, uri ->
          val bitmap = readBitmap(uri)
          try {
            val scale = PDF_LONG_EDGE_POINTS.toFloat() / maxOf(bitmap.width, bitmap.height)
            val width = (bitmap.width * scale).roundToInt().coerceAtLeast(1)
            val height = (bitmap.height * scale).roundToInt().coerceAtLeast(1)
            val page = document.startPage(PdfDocument.PageInfo.Builder(width, height, index + 1).create())
            try {
              page.canvas.drawBitmap(bitmap, null, RectF(0f, 0f, width.toFloat(), height.toFloat()), photoPaint)
            } finally {
              document.finishPage(page)
            }
          } finally {
            bitmap.recycle()
          }
        }
        file.outputStream().buffered().use { document.writeTo(it) }
      } finally {
        document.close()
      }
    }
  }

  private fun readBitmap(value: String): Bitmap {
    val uri = Uri.parse(value)
    require(uri.scheme == "file" && uri.authority.isNullOrEmpty())
    val file = File(requireNotNull(uri.path)).canonicalFile
    require(file.path.startsWith(cacheDir.canonicalPath + File.separator) && file.isFile)
    // Expo Camera normalizes orientation and returns the resulting dimensions
    // when taking the photo with skipProcessing=false.
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeFile(file.path, bounds)
    val longest = maxOf(bounds.outWidth, bounds.outHeight)
    require(longest > 0)
    var sampleSize = 1
    while (longest / sampleSize > MAX_PAGE_EDGE * 2) sampleSize *= 2
    val options = BitmapFactory.Options().apply { inSampleSize = sampleSize }
    val bitmap = checkNotNull(BitmapFactory.decodeFile(file.path, options))
    val scale = MAX_PAGE_EDGE.toFloat() / maxOf(bitmap.width, bitmap.height)
    if (scale >= 1f) return bitmap
    return try {
      Bitmap.createScaledBitmap(
        bitmap,
        (bitmap.width * scale).roundToInt().coerceAtLeast(1),
        (bitmap.height * scale).roundToInt().coerceAtLeast(1),
        true,
      )
    } finally {
      bitmap.recycle()
    }
  }

  private fun writeTempFile(extension: String, write: (File) -> Unit): String {
    val file = File.createTempFile("folio-scan-", extension, cacheDir)
    var completed = false
    try {
      write(file)
      completed = true
      return Uri.fromFile(file).toString()
    } finally {
      if (!completed) file.delete()
    }
  }
}
