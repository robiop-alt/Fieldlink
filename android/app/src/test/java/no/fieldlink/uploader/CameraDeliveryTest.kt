package no.fieldlink.uploader

import org.junit.Assert.*
import org.junit.Test

class CameraDeliveryTest {
    @Test fun temporaryFailuresHaveBoundedRetries() {
        for(status in listOf(null,408,429,500,503,504)) {
            assertEquals(listOf(3L,10L,30L,null),(0..3).map { CameraDelivery.retrySeconds(it,status) })
        }
    }

    @Test fun successAndInvalidObservationsAreNeverRetried() {
        for(status in listOf(200,400,401,403,404,422))
            assertNull(CameraDelivery.retrySeconds(0,status))
    }
}
