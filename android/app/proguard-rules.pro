# Capacitor 运行时与插件通过反射加载，必须整体保留
-keep class com.getcapacitor.** { *; }
-keep class com.splayer.next.plugins.** { *; }

# 反射调用的 @PluginMethod / @CapacitorPlugin 注解必须保留
-keepattributes *Annotation*, Signature, InnerClasses, EnclosingMethod

# androidx.media3 session 通过 Binder 跨进程回传，保留其公开 API
-keep class androidx.media3.session.** { *; }
-dontwarn androidx.media3.**

# OkHttp 5 在 JVM 上是多平台实现，无需警告
-dontwarn okhttp3.**
-dontwarn okio.**
-dontwarn org.conscrypt.**
-dontwarn org.bouncycastle.**
-dontwarn org.openjsse.**

# 保留行号信息便于定位线上崩溃
-keepattributes SourceFile,LineNumberTable
-renamesourcefileattribute SourceFile
