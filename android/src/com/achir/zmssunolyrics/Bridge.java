package com.achir.zmssunolyrics;

import android.content.ClipData;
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
            case "to_editor": return toEditor(p);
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

    /**
     * 送到歌詞字幕編輯（Android 版 1.0.7 以上）：明確指定對方 App 的 IMPORT_SONG，
     * 附上「下載」裡 MP3 與卡拉OK字幕的 content:// 網址＋暫時讀取權限；對方會馬上複製進去、建成新歌曲並打開。
     */
    static final String EDITOR = "com.achir.zmslyrics";
    JSONObject toEditor(JSONObject p) throws Exception {
        if (Build.VERSION.SDK_INT < 29) throw new Exception("Android 10 以上才能直接送；這支手機請用「分享 MP3」「分享卡拉OK字幕」傳給歌詞字幕編輯");
        String mp3 = files.getString(p.optString("mp3"), null);
        if (p.optString("mp3").isEmpty() || mp3 == null) throw new Exception("找不到 MP3，請先按「下載」");
        String ass = p.optString("ass").isEmpty() ? null : files.getString(p.optString("ass"), null);
        final Uri audio = Uri.parse(mp3);
        final Uri sub = ass == null ? null : Uri.parse(ass);
        final Intent i = new Intent("com.achir.zmslyrics.IMPORT_SONG").setPackage(EDITOR)
                .putExtra(Intent.EXTRA_STREAM, audio)
                .putExtra("name", p.optString("name")).putExtra("artist", p.optString("artist")).putExtra("lyrics", p.optString("lyrics"))
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
        ClipData clip = ClipData.newRawUri("song", audio);           // 用 ClipData 帶網址，讀取權限才會套用到每個檔案
        if (sub != null) { clip.addItem(new ClipData.Item(sub)); i.putExtra("ass", sub); }
        i.setClipData(clip);
        if (a.getPackageManager().resolveActivity(i, 0) == null)
            throw new Exception("這支手機還沒有安裝「資料助秘歌詞字幕編輯」1.0.7 以上版本。請先到 https://github.com/achir1015/zms-lyrics/releases/latest 下載 Android 版安裝或更新。");
        a.runOnUiThread(() -> { try { a.startActivity(i); } catch (Exception e) { a.js("alert(" + JSONObject.quote("無法打開歌詞字幕編輯：" + e.getMessage()) + ")"); } });
        return new JSONObject().put("sent", true).put("subtitle", sub != null);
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
