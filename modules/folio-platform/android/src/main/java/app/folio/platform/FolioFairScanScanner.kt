package app.folio.platform

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.ContentResolver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ResolveInfo
import android.graphics.pdf.PdfRenderer
import android.net.Uri
import android.os.ParcelFileDescriptor
import android.os.Process
import expo.modules.kotlin.Promise
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.RandomAccessFile
import java.util.UUID
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.RejectedExecutionException
import java.util.concurrent.atomic.AtomicBoolean

// FairScan (GPL-3, https://github.com/pynicolas/FairScan) is a libre Android
// document scanner. Its README documents an experimental intent, "Experimental:
// Scan to PDF via intent", that Folio offers next to the bundled ML Kit scanner:
// ML Kit needs Google Play Services, which a de-Googled phone cannot offer.
//
// The contract is narrow, and FairScan states that it may change between
// versions. Folio checks every part of it before trusting the result:
//   * the request is pinned to the official `org.fairscan.app` package, so no
//     other app can answer it, and resolved with `MATCH_DEFAULT_ONLY`, which is
//     exactly what `startActivityForResult` will start;
//   * no extras are sent and none are expected back;
//   * `RESULT_OK` carries the PDF in `Intent.getData()` (mirrored in
//     `clipData`), a `content://org.fairscan.app.fileprovider/...` URI behind a
//     temporary `FLAG_GRANT_READ_URI_PERMISSION` grant;
//   * `RESULT_CANCELED` means the person backed out;
//   * FairScan may delete its copy afterwards, so the result is opened while
//     it is delivered and copied, bounded, into Folio's private cache.
//
// The copy and the PDF inspection run on a worker thread. Every rejection uses
// a stable code and a fixed message: provider paths and exception text never
// reach JavaScript, which maps the codes to localized copy.
//
// When Android kills Folio's process while FairScan is open, the result is
// delivered to a fresh process that has no pending request and is dropped.
// FairScan keeps nothing for Folio, so the person scans again.
internal const val FAIRSCAN_SCAN_TO_PDF_ACTION = "org.fairscan.app.action.SCAN_TO_PDF"
internal const val FAIRSCAN_PACKAGE_NAME = "org.fairscan.app"
internal const val FAIRSCAN_FILE_PROVIDER_AUTHORITY = "org.fairscan.app.fileprovider"
internal const val FAIRSCAN_REQUEST_CODE = 0xFA15

// Stable rejection codes; `src/lib/fairscan-contract.ts` maps each of them.
internal const val FAIRSCAN_ERROR_UNAVAILABLE = "ERR_FAIRSCAN_UNAVAILABLE"
internal const val FAIRSCAN_ERROR_NO_ACTIVITY = "ERR_FAIRSCAN_NO_ACTIVITY"
internal const val FAIRSCAN_ERROR_BUSY = "ERR_FAIRSCAN_BUSY"
internal const val FAIRSCAN_ERROR_LAUNCH = "ERR_FAIRSCAN_LAUNCH"
internal const val FAIRSCAN_ERROR_INVALID_RESULT = "ERR_FAIRSCAN_INVALID_RESULT"
internal const val FAIRSCAN_ERROR_TOO_LARGE = "ERR_FAIRSCAN_TOO_LARGE"
internal const val FAIRSCAN_ERROR_COPY = "ERR_FAIRSCAN_COPY"
internal const val FAIRSCAN_ERROR_ABANDONED = "ERR_FAIRSCAN_ABANDONED"

private const val SCAN_CACHE_DIRECTORY = "folio-scans"
private const val SCAN_FILE_PREFIX = "fairscan-"
private const val COPY_BUFFER_BYTES = 64 * 1024

// Mirrors `DEFAULT_MAX_INTAKE_BYTES` in `src/lib/intake.ts`: a larger PDF would
// be refused by intake anyway, so the copy stops before filling the cache.
private const val MAX_SCAN_BYTES = 250L * 1024L * 1024L

// A PDF header may follow up to 1 KiB of leading bytes; the `%%EOF` marker may
// be followed by trailing whitespace.
private const val PDF_HEADER_WINDOW_BYTES = 1024
private const val PDF_TRAILER_WINDOW_BYTES = 2048
private val PDF_HEADER = "%PDF-".toByteArray(Charsets.US_ASCII)
private val PDF_TRAILER = "%%EOF".toByteArray(Charsets.US_ASCII)

// Mirrors `TEMPORARY_FILE_MAX_AGE_MS` in `src/lib/temporary-file-policy.ts`.
private const val SCAN_CACHE_MAX_AGE_MS = 24L * 60L * 60L * 1000L

private class FairScanRejection(val code: String, message: String) : Exception(message)

internal class FolioFairScanScanner {
  /** One scan request; the promise settles exactly once, whoever gets there first. */
  private class Request(private val promise: Promise) {
    private val settled = AtomicBoolean(false)

    fun resolve(value: Any?): Boolean {
      if (!settled.compareAndSet(false, true)) return false
      promise.resolve(value)
      return true
    }

    fun reject(code: String, message: String): Boolean {
      if (!settled.compareAndSet(false, true)) return false
      promise.reject(code, message, null)
      return true
    }
  }

  private val lock = Any()
  private var pending: Request? = null
  private val receiving = mutableSetOf<Request>()
  private val worker: ExecutorService = Executors.newSingleThreadExecutor()

  @Volatile
  private var destroyed = false

  fun isAvailable(context: Context): Boolean = resolveOfficialScanner(context) != null

  /** Runs on the main queue: it starts an activity. */
  fun launch(activity: Activity?, context: Context, promise: Promise) {
    val request = Request(promise)
    if (destroyed) {
      request.reject(FAIRSCAN_ERROR_ABANDONED, "Folio stopped waiting for FairScan.")
      return
    }
    if (activity == null) {
      request.reject(FAIRSCAN_ERROR_NO_ACTIVITY, "Folio has no foreground activity to start FairScan from.")
      return
    }
    if (resolveOfficialScanner(context) == null) {
      request.reject(FAIRSCAN_ERROR_UNAVAILABLE, "FairScan is not installed on this device.")
      return
    }
    synchronized(lock) {
      if (pending != null || receiving.isNotEmpty()) {
        request.reject(FAIRSCAN_ERROR_BUSY, "A FairScan scan is already running.")
        return
      }
      pending = request
    }

    removeStaleScans(context)
    try {
      activity.startActivityForResult(scanIntent(), FAIRSCAN_REQUEST_CODE)
    } catch (_: ActivityNotFoundException) {
      takePending()?.reject(FAIRSCAN_ERROR_UNAVAILABLE, "FairScan is not installed on this device.")
    } catch (_: Throwable) {
      takePending()?.reject(FAIRSCAN_ERROR_LAUNCH, "FairScan could not be started.")
    }
  }

  /** Returns true when this result belonged to a FairScan request. */
  fun handleResult(context: Context?, requestCode: Int, resultCode: Int, data: Intent?): Boolean {
    if (requestCode != FAIRSCAN_REQUEST_CODE) return false
    // A result without a pending request belongs to an earlier process or an
    // abandoned request. The file is FairScan's, so there is nothing to clean.
    val request = takePending() ?: return true

    if (resultCode == Activity.RESULT_CANCELED) {
      request.resolve(null)
      return true
    }
    if (resultCode != Activity.RESULT_OK || context == null) {
      request.reject(FAIRSCAN_ERROR_INVALID_RESULT, "FairScan returned an unexpected scan result.")
      return true
    }

    val descriptor = try {
      // Open now, while the grant is alive and before FairScan can remove the
      // file. The worker reads from this descriptor.
      openGrantedResult(context, data)
    } catch (rejection: FairScanRejection) {
      request.reject(rejection.code, rejection.message ?: "FairScan returned an unusable scan.")
      return true
    } catch (_: Throwable) {
      request.reject(FAIRSCAN_ERROR_COPY, "The scanned PDF could not be read from FairScan.")
      return true
    }

    synchronized(lock) { receiving.add(request) }
    try {
      worker.execute { receive(context.applicationContext, request, descriptor) }
    } catch (_: RejectedExecutionException) {
      synchronized(lock) { receiving.remove(request) }
      closeQuietly(descriptor)
      request.reject(FAIRSCAN_ERROR_ABANDONED, "Folio stopped waiting for FairScan.")
    }
    return true
  }

  /** Called when the module goes away; any late result is discarded. */
  fun abandon() {
    destroyed = true
    val abandoned = synchronized(lock) {
      val requests = listOfNotNull(pending) + receiving
      pending = null
      receiving.clear()
      requests
    }
    abandoned.forEach { it.reject(FAIRSCAN_ERROR_ABANDONED, "Folio stopped waiting for FairScan.") }
    // Running work finishes and deletes its copy, because its request is settled.
    worker.shutdown()
  }

  private fun receive(context: Context, request: Request, descriptor: ParcelFileDescriptor) {
    var copy: File? = null
    try {
      copy = copyIntoPrivateCache(context, descriptor)
      requireRecognizablePdf(copy)
      val result = mapOf(
        "uri" to Uri.fromFile(copy).toString(),
        "pageCount" to readPageCount(copy),
      )
      if (!request.resolve(result)) copy.delete()
    } catch (rejection: FairScanRejection) {
      copy?.delete()
      request.reject(rejection.code, rejection.message ?: "FairScan returned an unusable scan.")
    } catch (_: Throwable) {
      copy?.delete()
      request.reject(FAIRSCAN_ERROR_COPY, "The scanned PDF could not be copied into Folio.")
    } finally {
      closeQuietly(descriptor)
      synchronized(lock) { receiving.remove(request) }
    }
  }

  private fun takePending(): Request? = synchronized(lock) {
    val request = pending
    pending = null
    request
  }

  private fun scanIntent(): Intent =
    Intent(FAIRSCAN_SCAN_TO_PDF_ACTION).setPackage(FAIRSCAN_PACKAGE_NAME)

  @Suppress("DEPRECATION")
  private fun resolveOfficialScanner(context: Context): ResolveInfo? =
    // Android 11+ hides other packages unless the intent is declared in the
    // manifest's `<queries>` block, which `withFolioPlatformIntegrations` adds.
    context.packageManager
      .queryIntentActivities(scanIntent(), PackageManager.MATCH_DEFAULT_ONLY)
      .firstOrNull { info ->
        val activity = info.activityInfo
        activity != null && activity.packageName == FAIRSCAN_PACKAGE_NAME && activity.exported
      }

  @Suppress("DEPRECATION")
  private fun openGrantedResult(context: Context, data: Intent?): ParcelFileDescriptor {
    if (data == null) invalid("FairScan did not return a scanned PDF.")
    val uri = data.data
      ?: data.clipData?.takeIf { it.itemCount > 0 }?.getItemAt(0)?.uri
      ?: invalid("FairScan did not return a scanned PDF.")

    if ((data.flags and Intent.FLAG_GRANT_READ_URI_PERMISSION) == 0) {
      invalid("FairScan did not grant read access to the scan.")
    }
    if (uri.scheme != ContentResolver.SCHEME_CONTENT || uri.authority != FAIRSCAN_FILE_PROVIDER_AUTHORITY) {
      invalid("FairScan returned a scan from an unexpected location.")
    }
    // Authorities are unique per device; when Android names an owner, it must
    // be FairScan itself.
    val owner = try {
      context.packageManager.resolveContentProvider(FAIRSCAN_FILE_PROVIDER_AUTHORITY, 0)?.packageName
    } catch (_: Throwable) {
      null
    }
    if (owner != null && owner != FAIRSCAN_PACKAGE_NAME) {
      invalid("FairScan returned a scan from an unexpected location.")
    }
    val granted = context.checkUriPermission(
      uri,
      Process.myPid(),
      Process.myUid(),
      Intent.FLAG_GRANT_READ_URI_PERMISSION,
    )
    if (granted != PackageManager.PERMISSION_GRANTED) {
      invalid("FairScan did not grant read access to the scan.")
    }

    val descriptor = context.contentResolver.openFileDescriptor(uri, "r")
      ?: throw FairScanRejection(FAIRSCAN_ERROR_COPY, "The scanned PDF could not be read from FairScan.")
    val declaredSize = descriptor.statSize
    if (declaredSize > MAX_SCAN_BYTES) {
      closeQuietly(descriptor)
      throw FairScanRejection(FAIRSCAN_ERROR_TOO_LARGE, "The scan is too large for Folio.")
    }
    return descriptor
  }

  private fun copyIntoPrivateCache(context: Context, descriptor: ParcelFileDescriptor): File {
    val directory = scanDirectory(context)
    if (!directory.exists() && !directory.mkdirs()) {
      throw FairScanRejection(FAIRSCAN_ERROR_COPY, "Folio's private scan cache is unavailable.")
    }
    val destination = File(directory, "$SCAN_FILE_PREFIX${UUID.randomUUID()}.pdf")
    var copied = 0L
    try {
      FileInputStream(descriptor.fileDescriptor).use { source ->
        FileOutputStream(destination).use { output ->
          val buffer = ByteArray(COPY_BUFFER_BYTES)
          while (true) {
            if (destroyed) {
              throw FairScanRejection(FAIRSCAN_ERROR_ABANDONED, "Folio stopped waiting for FairScan.")
            }
            val read = source.read(buffer)
            if (read < 0) break
            copied += read
            if (copied > MAX_SCAN_BYTES) {
              throw FairScanRejection(FAIRSCAN_ERROR_TOO_LARGE, "The scan is too large for Folio.")
            }
            output.write(buffer, 0, read)
          }
          output.fd.sync()
        }
      }
      if (copied <= 0L) invalid("FairScan returned an empty PDF.")
    } catch (error: Throwable) {
      destination.delete()
      throw error
    }
    return destination
  }

  /** Refuses anything that does not start and end like a PDF document. */
  private fun requireRecognizablePdf(file: File) {
    RandomAccessFile(file, "r").use { input ->
      val length = input.length()
      val head = ByteArray(minOf(length, PDF_HEADER_WINDOW_BYTES.toLong()).toInt())
      input.readFully(head)
      val tailLength = minOf(length, PDF_TRAILER_WINDOW_BYTES.toLong()).toInt()
      val tail = ByteArray(tailLength)
      input.seek(length - tailLength)
      input.readFully(tail)
      if (!head.containsSequence(PDF_HEADER) || !tail.containsSequence(PDF_TRAILER)) {
        invalid("FairScan did not return a PDF.")
      }
    }
  }

  private fun readPageCount(file: File): Int? = try {
    ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY).use { descriptor ->
      PdfRenderer(descriptor).use { renderer -> renderer.pageCount }
    }
  } catch (_: Throwable) {
    // The file already passed the PDF header and trailer checks. Android's
    // renderer refuses some valid PDFs (for example encrypted ones), and the
    // page count is only a hint for Folio's review screen.
    null
  }

  private fun removeStaleScans(context: Context) {
    try {
      val threshold = System.currentTimeMillis() - SCAN_CACHE_MAX_AGE_MS
      scanDirectory(context).listFiles()?.forEach { file ->
        if (file.isFile && file.name.startsWith(SCAN_FILE_PREFIX) && file.lastModified() < threshold) {
          file.delete()
        }
      }
    } catch (_: Throwable) {
      // Cache hygiene is best effort and never blocks a scan.
    }
  }

  private fun scanDirectory(context: Context) = File(context.cacheDir, SCAN_CACHE_DIRECTORY)

  private fun invalid(message: String): Nothing =
    throw FairScanRejection(FAIRSCAN_ERROR_INVALID_RESULT, message)

  private fun closeQuietly(descriptor: ParcelFileDescriptor) {
    try {
      descriptor.close()
    } catch (_: Throwable) {
      // Nothing useful remains to do with a descriptor that will not close.
    }
  }
}

private fun ByteArray.containsSequence(needle: ByteArray): Boolean {
  if (needle.isEmpty() || size < needle.size) return false
  outer@ for (start in 0..size - needle.size) {
    for (offset in needle.indices) {
      if (this[start + offset] != needle[offset]) continue@outer
    }
    return true
  }
  return false
}
