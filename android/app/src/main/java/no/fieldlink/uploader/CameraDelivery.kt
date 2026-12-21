package no.fieldlink.uploader

/** Retry only the same verified clip and the same confirmed observation. */
internal object CameraDelivery {
    const val SAMPLE_INTERVAL_MS = 2_000L
    private val delays = listOf(3L, 10L, 30L)

    fun retrySeconds(attempt: Int, status: Int?): Long? {
        if (status != null && status !in 500..599 && status !in listOf(408, 429)) return null
        return delays.getOrNull(attempt)
    }
}
