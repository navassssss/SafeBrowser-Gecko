package com.yourcompany.safebrowser

import java.io.File
import java.nio.file.Files
import org.junit.Assert.*
import org.junit.Assume.assumeNoException
import org.junit.Test

class LogoutCacheCleanerTest {
    @Test fun removesNestedCacheButKeepsRootAndNeighboringFiles() {
        val sandbox = Files.createTempDirectory("logout-cache-test").toFile()
        try {
            val cache = File(sandbox, "cache").apply { mkdir() }
            File(cache, "uploads/nested").mkdirs()
            File(cache, "uploads/nested/private.txt").writeText("session")
            File(cache, "image.tmp").writeText("image")
            val downloaded = File(sandbox, "document.pdf").apply { writeText("keep") }
            LogoutCacheCleaner.clear(cache)
            assertTrue(cache.isDirectory)
            assertEquals(0, cache.listFiles()!!.size)
            assertEquals("keep", downloaded.readText())
            LogoutCacheCleaner.clear(cache) // Retry is safe after success.
        } finally { sandbox.deleteRecursively() }
    }

    @Test fun rejectsLinksOutsideTheSelectedCache() {
        val sandbox = Files.createTempDirectory("logout-link-test").toFile()
        val link = File(sandbox, "cache/linked")
        try {
            val cache = File(sandbox, "cache").apply { mkdir() }
            val outside = File(sandbox, "downloaded.txt").apply { writeText("keep") }
            try { Files.createSymbolicLink(link.toPath(), outside.toPath()) }
            catch (e: Exception) { assumeNoException("Symbolic links unavailable on this host", e) }
            try { LogoutCacheCleaner.clear(cache); fail("Must reject cache escape") }
            catch (_: IllegalStateException) { assertEquals("keep", outside.readText()) }
        } finally {
            Files.deleteIfExists(link.toPath())
            sandbox.deleteRecursively()
        }
    }

    @Test fun missingCacheIsAlreadyClean() {
        val sandbox = Files.createTempDirectory("logout-missing-test").toFile()
        try { LogoutCacheCleaner.clear(File(sandbox, "missing")) }
        finally { sandbox.deleteRecursively() }
    }
}
