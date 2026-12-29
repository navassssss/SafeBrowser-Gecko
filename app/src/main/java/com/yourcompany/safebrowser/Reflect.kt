import org.mozilla.geckoview.GeckoSession

fun main() {
    val clazz = GeckoSession::class.java
    println("GeckoSession methods:")
    clazz.methods.forEach {
        if (it.name.contains("udio") || it.name.contains("mute") || it.name.contains("Mute")) {
            println(it.name)
        }
    }
}
