package com.achir.zmssunolyrics;

import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.util.Base64;

import org.json.JSONArray;
import org.json.JSONObject;
import org.json.JSONTokener;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URL;
import java.net.URLDecoder;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.HashMap;
import java.util.Map;

/**
 * Suno 官方 MCP（https://api.suno.com/mcp）用戶端 — 和電腦版 zsl/suno.py 相同：
 * OAuth（動態註冊＋PKCE）：手機瀏覽器打開 Suno 授權頁 → 登入、按「允許」→ 轉回本機 http://127.0.0.1:埠/oauth/suno
 * （App 自己開的小伺服器收授權碼）→ 換權杖，存在 App 自己的資料裡；權杖快到期自動更新。
 * 工具呼叫走 MCP Streamable HTTP（JSON-RPC），回應可能是 JSON 或 SSE；工具文字是「JSON＋換行＋說明」，只取開頭的 JSON。
 */
final class Suno {
    static final String MCP = "https://api.suno.com/mcp";
    static final String AUTH = "https://studio-api-prod.suno.com/api/v2/external/oauth";
    static final String SCOPE = "api:v0 credits:spend download library:read library:search library:write offline_access profile:read";
    static final String PROTOCOL = "2025-06-18";

    final Context ctx;
    final SharedPreferences sp;
    String session;

    Suno(Context c) { ctx = c.getApplicationContext(); sp = ctx.getSharedPreferences("suno", Context.MODE_PRIVATE); }

    static final class Res { int code; Map<String, String> headers = new HashMap<>(); String body; }

    static Res post(String url, String body, String type, Map<String, String> h, int timeoutMs) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setRequestMethod("POST");
        c.setConnectTimeout(20000);
        c.setReadTimeout(timeoutMs);
        c.setDoOutput(true);
        c.setRequestProperty("Content-Type", type);
        c.setRequestProperty("User-Agent", "ZMSSunoLyricsAndroid");
        if (h != null) for (Map.Entry<String, String> e : h.entrySet()) c.setRequestProperty(e.getKey(), e.getValue());
        try (OutputStream o = c.getOutputStream()) { o.write(body.getBytes(StandardCharsets.UTF_8)); }
        Res r = new Res();
        r.code = c.getResponseCode();
        for (Map.Entry<String, java.util.List<String>> e : c.getHeaderFields().entrySet())
            if (e.getKey() != null && !e.getValue().isEmpty()) r.headers.put(e.getKey().toLowerCase(), e.getValue().get(0));
        InputStream in = r.code >= 400 ? c.getErrorStream() : c.getInputStream();
        r.body = in == null ? "" : readAll(in);
        c.disconnect();
        return r;
    }

    static String readAll(InputStream in) throws Exception {
        ByteArrayOutputStream b = new ByteArrayOutputStream();
        byte[] buf = new byte[16384];
        int n;
        while ((n = in.read(buf)) > 0) b.write(buf, 0, n);
        in.close();
        return b.toString("UTF-8");
    }

    static String form(String... kv) throws Exception {
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i + 1 < kv.length; i += 2) {
            if (sb.length() > 0) sb.append('&');
            sb.append(URLEncoder.encode(kv[i], "UTF-8")).append('=').append(URLEncoder.encode(kv[i + 1], "UTF-8"));
        }
        return sb.toString();
    }

    // ============================================================ 登入
    boolean connected() { return sp.contains("refresh") || sp.contains("access"); }

    JSONObject status() throws Exception {
        JSONObject o = new JSONObject();
        o.put("connected", connected());
        o.put("handle", sp.getString("handle", ""));
        return o;
    }

    /** 打開瀏覽器讓使用者登入 Suno；最多等 10 分鐘拿到授權碼。成功回傳 status()。 */
    JSONObject login(MainActivity a) throws Exception {
        try (ServerSocket ss = new ServerSocket(0, 4, InetAddress.getByName("127.0.0.1"))) {
            ss.setSoTimeout(600000);
            String redirect = "http://127.0.0.1:" + ss.getLocalPort() + "/oauth/suno";
            JSONObject reg = new JSONObject();
            reg.put("client_name", "資料助秘Suno歌詞產生器（Android）");
            reg.put("redirect_uris", new JSONArray().put(redirect));
            reg.put("grant_types", new JSONArray().put("authorization_code").put("refresh_token"));
            reg.put("response_types", new JSONArray().put("code"));
            reg.put("token_endpoint_auth_method", "none");
            reg.put("scope", SCOPE);
            Res r = post(AUTH + "/register/", reg.toString(), "application/json", null, 30000);
            if (r.code != 200 && r.code != 201) throw new Exception("無法向 Suno 註冊（" + r.code + "）");
            String cid = new JSONObject(r.body).getString("client_id");
            byte[] rnd = new byte[48];
            new SecureRandom().nextBytes(rnd);
            String ver = Base64.encodeToString(rnd, Base64.URL_SAFE | Base64.NO_PADDING | Base64.NO_WRAP);
            String chal = Base64.encodeToString(MessageDigest.getInstance("SHA-256").digest(ver.getBytes(StandardCharsets.US_ASCII)),
                    Base64.URL_SAFE | Base64.NO_PADDING | Base64.NO_WRAP);
            byte[] st = new byte[16];
            new SecureRandom().nextBytes(st);
            String state = Base64.encodeToString(st, Base64.URL_SAFE | Base64.NO_PADDING | Base64.NO_WRAP);
            String url = AUTH + "/authorize/?" + form("response_type", "code", "client_id", cid, "redirect_uri", redirect, "scope", SCOPE,
                    "state", state, "code_challenge", chal, "code_challenge_method", "S256", "resource", MCP);
            a.runOnUiThread(() -> {
                try { a.startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); } catch (Exception ignored) { }
            });
            // 等瀏覽器轉回來（可能先有 favicon 之類的請求，只認 /oauth/suno）
            Map<String, String> q = null;
            while (q == null) {
                try (Socket s = ss.accept()) {
                    s.setSoTimeout(10000);
                    InputStream in = s.getInputStream();
                    StringBuilder line = new StringBuilder();
                    int ch;
                    while ((ch = in.read()) >= 0 && ch != '\n') line.append((char) ch);
                    String[] parts = line.toString().split(" ");
                    String path = parts.length > 1 ? parts[1] : "";
                    boolean ours = path.startsWith("/oauth/suno");
                    String html = "<!DOCTYPE html><html><head><meta charset=utf-8><meta name=viewport content='width=device-width'></head>"
                            + "<body style='font-family:sans-serif;text-align:center;padding:60px 20px'><h2>"
                            + (ours ? "✅ 已連接 Suno" : "") + "</h2><p>" + (ours ? "請回到「Suno歌詞產生器」App。" : "") + "</p></body></html>";
                    byte[] b = html.getBytes(StandardCharsets.UTF_8);
                    OutputStream o = s.getOutputStream();
                    o.write(("HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: " + b.length + "\r\nConnection: close\r\n\r\n").getBytes(StandardCharsets.US_ASCII));
                    o.write(b);
                    o.flush();
                    if (ours) {
                        q = new HashMap<>();
                        int i = path.indexOf('?');
                        if (i >= 0) for (String kv : path.substring(i + 1).split("&")) {
                            int j = kv.indexOf('=');
                            if (j > 0) q.put(URLDecoder.decode(kv.substring(0, j), "UTF-8"), URLDecoder.decode(kv.substring(j + 1), "UTF-8"));
                        }
                    }
                }
            }
            a.runOnUiThread(() -> a.startActivity(new Intent(a, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_REORDER_TO_FRONT)));
            if (q.containsKey("error")) throw new Exception("您沒有允許連接（" + q.get("error") + "）");
            if (!state.equals(q.get("state"))) throw new Exception("登入來源不正確，請再試一次");
            Res t = post(AUTH + "/token/", form("grant_type", "authorization_code", "code", q.get("code"), "redirect_uri", redirect,
                    "client_id", cid, "code_verifier", ver, "resource", MCP), "application/x-www-form-urlencoded", null, 30000);
            if (t.code != 200) throw new Exception("Suno 沒有核發權杖（" + t.code + "）");
            save(cid, new JSONObject(t.body));
            session = null;
            try {
                JSONObject me = new JSONObject(call("account-me", new JSONObject()).toString());
                sp.edit().putString("handle", me.optString("handle", me.optString("display_name", ""))).apply();
            } catch (Exception ignored) { }
            return status();
        }
    }

    void save(String cid, JSONObject tok) {
        SharedPreferences.Editor e = sp.edit();
        e.putString("client_id", cid);
        e.putString("access", tok.optString("access_token"));
        if (!tok.optString("refresh_token").isEmpty()) e.putString("refresh", tok.optString("refresh_token"));
        e.putLong("expires", System.currentTimeMillis() + tok.optLong("expires_in", 900) * 1000L);
        e.apply();
    }

    void logout() {
        String rt = sp.getString("refresh", null), cid = sp.getString("client_id", null);
        if (rt != null && cid != null) {
            try { post(AUTH + "/revoke_token/", form("token", rt, "client_id", cid, "token_type_hint", "refresh_token"), "application/x-www-form-urlencoded", null, 10000); } catch (Exception ignored) { }
        }
        sp.edit().clear().apply();
        session = null;
    }

    synchronized String token(boolean force) throws Exception {
        String acc = sp.getString("access", null);
        if (acc == null) throw new Exception("還沒有連接 Suno 帳號：請按「連接 Suno 帳號」");
        if (!force && sp.getLong("expires", 0) - System.currentTimeMillis() > 60000) return acc;
        String rt = sp.getString("refresh", null);
        if (rt == null) { sp.edit().clear().apply(); throw new Exception("Suno 登入已過期，請重新連接"); }
        Res r = post(AUTH + "/token/", form("grant_type", "refresh_token", "refresh_token", rt, "client_id", sp.getString("client_id", ""),
                "resource", MCP), "application/x-www-form-urlencoded", null, 30000);
        if (r.code != 200) { sp.edit().clear().apply(); throw new Exception("Suno 登入已過期，請重新連接"); }
        save(sp.getString("client_id", ""), new JSONObject(r.body));
        return sp.getString("access", "");
    }

    // ============================================================ MCP
    JSONObject rpc(String method, JSONObject params, Integer id) throws Exception {
        String tok = token(false);
        for (int attempt = 0; attempt < 3; attempt++) {
            Map<String, String> h = new HashMap<>();
            h.put("Authorization", "Bearer " + tok);
            h.put("Accept", "application/json, text/event-stream");
            h.put("MCP-Protocol-Version", PROTOCOL);
            if (session != null && !"initialize".equals(method)) h.put("Mcp-Session-Id", session);
            JSONObject msg = new JSONObject();
            msg.put("jsonrpc", "2.0");
            msg.put("method", method);
            msg.put("params", params);
            if (id != null) msg.put("id", id);
            Res r = post(MCP, msg.toString(), "application/json", h, 180000);
            if (r.code == 401 && attempt == 0) { tok = token(true); continue; }
            if (r.code == 404 && session != null && !"initialize".equals(method)) { session = null; init(); continue; }
            if (r.code == 429) throw new Exception("Suno 目前太忙，請稍等一分鐘再試");
            if (r.code >= 400) throw new Exception("Suno 回應錯誤 " + r.code);
            if ("initialize".equals(method) && r.headers.containsKey("mcp-session-id")) session = r.headers.get("mcp-session-id");
            if (id == null) return null;
            return parse(r.body);
        }
        throw new Exception("無法連到 Suno");
    }

    static JSONObject parse(String text) throws Exception {
        String t = text.trim();
        if (t.startsWith("{")) return new JSONObject(t);
        JSONObject out = null;
        for (String block : t.split("\n\n")) {
            StringBuilder d = new StringBuilder();
            for (String l : block.split("\n")) if (l.startsWith("data:")) d.append(l.substring(5).trim());
            if (d.length() > 0) {
                try { JSONObject j = new JSONObject(d.toString()); if (j.has("result") || j.has("error")) out = j; } catch (Exception ignored) { }
            }
        }
        if (out == null) throw new Exception("看不懂 Suno 的回應");
        return out;
    }

    void init() throws Exception {
        JSONObject p = new JSONObject();
        p.put("protocolVersion", PROTOCOL);
        p.put("capabilities", new JSONObject());
        p.put("clientInfo", new JSONObject().put("name", "zms-suno-lyrics-android").put("version", "1"));
        rpc("initialize", p, 1);
        rpc("notifications/initialized", new JSONObject(), null);
    }

    /** 只取開頭的 JSON（後面常接一段給 AI 看的說明文字） */
    static Object leading(String raw) {
        int a = -1;
        for (int i = 0; i < raw.length(); i++) { char c = raw.charAt(i); if (c == '{' || c == '[') { a = i; break; } }
        if (a >= 0) {
            try { return new JSONTokener(raw.substring(a)).nextValue(); } catch (Exception ignored) { }
        }
        try { return new JSONObject().put("text", raw); } catch (Exception e) { return raw; }
    }

    synchronized Object call(String tool, JSONObject args) throws Exception {
        if (session == null) init();
        JSONObject p = new JSONObject();
        p.put("name", tool);
        p.put("arguments", args == null ? new JSONObject() : args);
        JSONObject res = rpc("tools/call", p, (int) (System.currentTimeMillis() % 1000000000L));
        if (res.has("error")) throw new Exception("Suno 工具錯誤：" + res.getJSONObject("error").optString("message"));
        JSONObject r = res.optJSONObject("result");
        if (r == null) return new JSONObject();
        Object data = r.opt("structuredContent");
        if (data == null) {
            StringBuilder sb = new StringBuilder();
            JSONArray content = r.optJSONArray("content");
            if (content != null) for (int i = 0; i < content.length(); i++) {
                JSONObject c = content.optJSONObject(i);
                if (c != null && "text".equals(c.optString("type"))) sb.append(c.optString("text")).append('\n');
            }
            data = leading(sb.toString().trim());
        }
        if (r.optBoolean("isError")) {
            String msg = data instanceof JSONObject ? ((JSONObject) data).optString("message", ((JSONObject) data).optString("error", data.toString())) : String.valueOf(data);
            throw new Exception("Suno：" + msg);
        }
        return data;
    }
}
