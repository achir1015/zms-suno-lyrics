package com.achir.zmssunolyrics;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.webkit.JavascriptInterface;

import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * 網頁呼叫的原生功能（window.ZSLNative.call(id, 方法, 參數 JSON)）：在背景執行，完成後呼叫 window.__zslRes(id, 成功, 結果 JSON)。
 * 方法：status、login、logout、mcp（Suno 工具）、save_url（下載 MP3）、save_text（歌詞、字幕）、share、open_url、version。
 * 檔案存在手機「下載/Suno歌詞產生器/歌名/」（檔案管理、其他 App 都看得到）。
 */
final class Bridge {
    static final String ROOT = "Suno歌詞產生器";
    final MainActivity a;
    final Suno suno;
    final SharedPreferences files;
    final ExecutorService pool = Executors.newFixedThreadPool(3);

    Bridge(MainActivity a) {
        this.a = a;
        suno = new Suno(a);
        files = a.getSharedPreferences("files", Context.MODE_PRIVATE);
    }

    static String version(Context c) {
        try { return c.getPackageManager().getPackageInfo(c.getPackageName(), 0).versionName; } catch (Exception e) { return "0"; }
    }

    @JavascriptInterface
    public void call(final String id, final String method, final String args) {
        pool.execute(() -> {
            String res;
            boolean ok = true;
            try {
                res = String.valueOf(run(method, new JSONObject(args == null || args.isEmpty() ? "{}" : args)));
            } catch (Throwable e) {
                ok = false;
                try { res = new JSONObject().put("error", String.valueOf(e.getMessage())).toString(); } catch (Exception x) { res = "{}"; }
            }
            a.js("window.__zslRes(" + JSONObject.quote(id) + "," + ok + "," + JSONObject.quote(res) + ")");
        });
    }

    Object run(String m, JSONObject p) throws Exception {
        switch (m) {
            case "status": return suno.status();
            case "login": return suno.login(a);
            case "logout": suno.logout(); return new JSONObject();
            case "mcp": return suno.call(p.getString("tool"), p.optJSONObject("args"));
            case "save_text": return save(p.optString("folder"), p.getString("name"), null, p.getString("text").getBytes(StandardCharsets.UTF_8));
            case "save_url": return save(p.optString("folder"), p.getString("name"), p.getString("url"), null);
            case "share": return share(p.getString("path"));
            case "open_url": {
                String u = p.getString("url");
                if (!u.startsWith("https://")) throw new Exception("只能開啟 https 網址");
                a.runOnUiThread(() -> { try { a.startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(u)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); } catch (Exception ignored) { } });
                return new JSONObject();
            }
            case "version": return new JSONObject().put("version", version(a)).put("platform", "android");
            default: throw new Exception("沒有這個功能：" + m);
        }
    }

    static String clean(String s) {
        s = s == null ? "" : s.replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]", "_").trim();
        return s.isEmpty() ? "Untitled" : s;
    }

    static String mime(String name) {
        String n = name.toLowerCase();
        if (n.endsWith(".mp3")) return "audio/mpeg";
        if (n.endsWith(".txt") || n.endsWith(".srt") || n.endsWith(".lrc") || n.endsWith(".ass")) return "text/plain";
        return "application/octet-stream";
    }

    /** 存檔：給網址就下載，給內容就直接寫；同名檔覆蓋。回傳 {path, folder} */
    JSONObject save(String folder, String name, String url, byte[] data) throws Exception {
        folder = clean(folder);
        name = clean(name);
        String rel = Environment.DIRECTORY_DOWNLOADS + "/" + ROOT + "/" + folder;
        String shown = "下載/" + ROOT + "/" + folder + "/" + name;
        InputStream in = null;
        HttpURLConnection c = null;
        if (url != null) {
            c = (HttpURLConnection) new URL(url).openConnection();
            c.setConnectTimeout(20000);
            c.setReadTimeout(120000);
            c.setRequestProperty("User-Agent", "ZMSSunoLyricsAndroid");
            if (c.getResponseCode() >= 400) throw new Exception("下載失敗（" + c.getResponseCode() + "）");
            in = c.getInputStream();
        }
        Uri uri = null;
        OutputStream out;
        ContentResolver cr = a.getContentResolver();
        if (Build.VERSION.SDK_INT >= 29) {
            Uri coll = MediaStore.Downloads.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY);
            String old = files.getString(shown, null);
            if (old != null) { try { cr.delete(Uri.parse(old), null, null); } catch (Exception ignored) { } }
            ContentValues v = new ContentValues();
            v.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
            v.put(MediaStore.MediaColumns.MIME_TYPE, mime(name));
            v.put(MediaStore.MediaColumns.RELATIVE_PATH, rel);
            v.put(MediaStore.MediaColumns.IS_PENDING, 1);
            uri = cr.insert(coll, v);
            if (uri == null) throw new Exception("無法在「下載」建立檔案");
            out = cr.openOutputStream(uri);
        } else {
            File dir = new File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS), ROOT + "/" + folder);
            dir.mkdirs();
            File f = new File(dir, name);
            out = new FileOutputStream(f);
            uri = Uri.fromFile(f);
        }
        long total = 0;
        try {
            if (data != null) { out.write(data); total = data.length; }
            else {
                byte[] buf = new byte[65536];
                int n;
                while ((n = in.read(buf)) > 0) { out.write(buf, 0, n); total += n; }
            }
        } finally {
            out.close();
            if (in != null) in.close();
            if (c != null) c.disconnect();
        }
        if (url != null && total < 10000) throw new Exception("下載的檔案不完整，請再試一次");
        if (Build.VERSION.SDK_INT >= 29) {
            ContentValues v = new ContentValues();
            v.put(MediaStore.MediaColumns.IS_PENDING, 0);
            cr.update(uri, v, null, null);
        }
        files.edit().putString(shown, uri.toString()).apply();
        return new JSONObject().put("path", shown).put("folder", "下載/" + ROOT + "/" + folder).put("size", total);
    }

    JSONObject share(String path) throws Exception {
        String u = files.getString(path, null);
        if (u == null) throw new Exception("找不到這個檔案，請重新下載");
        final Uri uri = Uri.parse(u);
        final String type = mime(path);
        a.runOnUiThread(() -> {
            Intent send = new Intent(Intent.ACTION_SEND).setType(type).putExtra(Intent.EXTRA_STREAM, uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            try { a.startActivity(Intent.createChooser(send, "分享").addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)); } catch (Exception ignored) { }
        });
        return new JSONObject();
    }
}
