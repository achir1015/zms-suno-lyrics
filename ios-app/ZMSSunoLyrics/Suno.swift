import CryptoKit
import Foundation
import SafariServices
import UIKit

/// Suno 官方 MCP（https://api.suno.com/mcp）用戶端 — 和電腦版 zsl/suno.py、Android 版 Suno.java 相同：
/// OAuth（動態註冊＋PKCE）：App 內的 Safari 打開 Suno 授權頁 → 登入、按「允許」→ 轉回 http://127.0.0.1:埠/oauth/suno
/// （LocalServer 收到授權碼）→ 換權杖存在 App 自己的設定裡；權杖快到期自動更新。
/// 工具呼叫走 MCP Streamable HTTP（JSON-RPC），回應可能是 JSON 或 SSE；工具文字是「JSON＋換行＋說明」，只取開頭的 JSON。
final class Suno {
    static let shared = Suno()
    static let mcpURL = URL(string: "https://api.suno.com/mcp")!
    static let auth = "https://studio-api-prod.suno.com/api/v2/external/oauth"
    static let scope = "api:v0 credits:spend download library:read library:search library:write offline_access profile:read"
    static let proto = "2025-06-18"

    struct Err: LocalizedError { let msg: String; var errorDescription: String? { msg } }
    private let d = UserDefaults.standard
    private var session: String?
    private var pending: (state: String, verifier: String, cid: String, redirect: String, cont: CheckedContinuation<[String: String], Error>)?
    private weak var safari: SFSafariViewController?
    private let lock = NSLock()

    // ============================================================ HTTP
    private func post(_ url: URL, _ body: Data, _ type: String, _ headers: [String: String] = [:], timeout: TimeInterval = 180) async throws -> (Int, [String: String], String) {
        var r = URLRequest(url: url, timeoutInterval: timeout)
        r.httpMethod = "POST"
        r.httpBody = body
        r.setValue(type, forHTTPHeaderField: "Content-Type")
        r.setValue("ZMSSunoLyricsIOS", forHTTPHeaderField: "User-Agent")
        for (k, v) in headers { r.setValue(v, forHTTPHeaderField: k) }
        let (data, resp) = try await URLSession.shared.data(for: r)
        let h = resp as! HTTPURLResponse
        var hd: [String: String] = [:]
        for (k, v) in h.allHeaderFields { hd["\(k)".lowercased()] = "\(v)" }
        return (h.statusCode, hd, String(decoding: data, as: UTF8.self))
    }
    private func form(_ kv: [(String, String)]) -> Data {
        var allowed = CharacterSet.alphanumerics; allowed.insert(charactersIn: "-._~")
        return Data(kv.map { "\($0.0)=\($0.1.addingPercentEncoding(withAllowedCharacters: allowed) ?? "")" }.joined(separator: "&").utf8)
    }
    private static func b64url(_ d: Data) -> String {
        d.base64EncodedString().replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "")
    }

    // ============================================================ 登入
    var connected: Bool { d.string(forKey: "suno.access") != nil }
    func status() -> [String: Any] { ["connected": connected, "handle": d.string(forKey: "suno.handle") ?? ""] }

    @MainActor
    func login() async throws -> [String: Any] {
        let redirect = "http://127.0.0.1:\(LocalServer.shared.port)/oauth/suno"
        let reg: [String: Any] = ["client_name": "資料助秘Suno歌詞產生器（iPhone／iPad）", "redirect_uris": [redirect],
                                  "grant_types": ["authorization_code", "refresh_token"], "response_types": ["code"],
                                  "token_endpoint_auth_method": "none", "scope": Suno.scope]
        let (st, _, body) = try await post(URL(string: Suno.auth + "/register/")!, try JSONSerialization.data(withJSONObject: reg), "application/json", timeout: 30)
        guard st == 200 || st == 201, let cid = (try? JSONSerialization.jsonObject(with: Data(body.utf8)) as? [String: Any])?["client_id"] as? String
        else { throw Err(msg: "無法向 Suno 註冊（\(st)）") }
        var rnd = [UInt8](repeating: 0, count: 48); _ = SecRandomCopyBytes(kSecRandomDefault, 48, &rnd)
        let verifier = Suno.b64url(Data(rnd))
        let challenge = Suno.b64url(Data(SHA256.hash(data: Data(verifier.utf8))))
        var srnd = [UInt8](repeating: 0, count: 16); _ = SecRandomCopyBytes(kSecRandomDefault, 16, &srnd)
        let state = Suno.b64url(Data(srnd))
        var comp = URLComponents(string: Suno.auth + "/authorize/")!
        comp.queryItems = [("response_type", "code"), ("client_id", cid), ("redirect_uri", redirect), ("scope", Suno.scope), ("state", state),
                           ("code_challenge", challenge), ("code_challenge_method", "S256"), ("resource", Suno.mcpURL.absoluteString)].map { URLQueryItem(name: $0.0, value: $0.1) }
        let q: [String: String] = try await withCheckedThrowingContinuation { cont in
            lock.lock(); pending = (state, verifier, cid, redirect, cont); lock.unlock()
            let vc = SFSafariViewController(url: comp.url!)
            vc.dismissButtonStyle = .cancel
            safari = vc
            Web.shared.presentTop(vc)
        }
        if let e = q["error"] { throw Err(msg: "您沒有允許連接（\(e)）") }
        guard q["state"] == state, let code = q["code"] else { throw Err(msg: "登入來源不正確，請再試一次") }
        let (ts, _, tb) = try await post(URL(string: Suno.auth + "/token/")!, form([("grant_type", "authorization_code"), ("code", code), ("redirect_uri", redirect),
                                                                                  ("client_id", cid), ("code_verifier", verifier), ("resource", Suno.mcpURL.absoluteString)]),
                                         "application/x-www-form-urlencoded", timeout: 30)
        guard ts == 200, let tok = try? JSONSerialization.jsonObject(with: Data(tb.utf8)) as? [String: Any] else { throw Err(msg: "Suno 沒有核發權杖（\(ts)）") }
        save(cid, tok)
        session = nil
        if let me = try? await call("account-me", [:]) as? [String: Any] {
            d.set((me["handle"] as? String) ?? (me["display_name"] as? String) ?? "", forKey: "suno.handle")
        }
        return status()
    }

    /// LocalServer 收到 /oauth/suno 時呼叫（主執行緒）
    func callback(_ q: [String: String]) {
        lock.lock(); let p = pending; pending = nil; lock.unlock()
        safari?.dismiss(animated: true)
        p?.cont.resume(returning: q)
    }
    /// 使用者按 Safari 的「取消」
    func cancelled() {
        lock.lock(); let p = pending; pending = nil; lock.unlock()
        p?.cont.resume(throwing: Err(msg: "已取消登入"))
    }

    private func save(_ cid: String, _ tok: [String: Any]) {
        d.set(cid, forKey: "suno.cid")
        d.set(tok["access_token"] as? String, forKey: "suno.access")
        if let rt = tok["refresh_token"] as? String, !rt.isEmpty { d.set(rt, forKey: "suno.refresh") }
        let exp = (tok["expires_in"] as? Double) ?? Double((tok["expires_in"] as? Int) ?? 900)
        d.set(Date().timeIntervalSince1970 + exp, forKey: "suno.expires")
    }

    func logout() async {
        if let rt = d.string(forKey: "suno.refresh"), let cid = d.string(forKey: "suno.cid") {
            _ = try? await post(URL(string: Suno.auth + "/revoke_token/")!, form([("token", rt), ("client_id", cid), ("token_type_hint", "refresh_token")]),
                                "application/x-www-form-urlencoded", timeout: 10)
        }
        for k in ["suno.cid", "suno.access", "suno.refresh", "suno.expires", "suno.handle"] { d.removeObject(forKey: k) }
        session = nil
    }

    private func token(force: Bool = false) async throws -> String {
        guard let acc = d.string(forKey: "suno.access") else { throw Err(msg: "還沒有連接 Suno 帳號：請按「連接 Suno 帳號」") }
        if !force && d.double(forKey: "suno.expires") - Date().timeIntervalSince1970 > 60 { return acc }
        guard let rt = d.string(forKey: "suno.refresh") else { await logout(); throw Err(msg: "Suno 登入已過期，請重新連接") }
        let (st, _, body) = try await post(URL(string: Suno.auth + "/token/")!, form([("grant_type", "refresh_token"), ("refresh_token", rt),
                                                                                    ("client_id", d.string(forKey: "suno.cid") ?? ""), ("resource", Suno.mcpURL.absoluteString)]),
                                           "application/x-www-form-urlencoded", timeout: 30)
        guard st == 200, let tok = try? JSONSerialization.jsonObject(with: Data(body.utf8)) as? [String: Any] else {
            for k in ["suno.access", "suno.refresh"] { d.removeObject(forKey: k) }
            throw Err(msg: "Suno 登入已過期，請重新連接")
        }
        save(d.string(forKey: "suno.cid") ?? "", tok)
        return d.string(forKey: "suno.access") ?? ""
    }

    // ============================================================ MCP
    private func rpc(_ method: String, _ params: [String: Any], id: Int?) async throws -> [String: Any]? {
        var tok = try await token()
        for attempt in 0..<3 {
            var h = ["Authorization": "Bearer " + tok, "Accept": "application/json, text/event-stream", "MCP-Protocol-Version": Suno.proto]
            if let s = session, method != "initialize" { h["Mcp-Session-Id"] = s }
            var msg: [String: Any] = ["jsonrpc": "2.0", "method": method, "params": params]
            if let id { msg["id"] = id }
            let (st, hd, body) = try await post(Suno.mcpURL, try JSONSerialization.data(withJSONObject: msg), "application/json", h)
            if st == 401 && attempt == 0 { tok = try await token(force: true); continue }
            if st == 404 && session != nil && method != "initialize" { session = nil; try await initialize(); continue }
            if st == 429 { throw Err(msg: "Suno 目前太忙，請稍等一分鐘再試") }
            if st >= 400 { throw Err(msg: "Suno 回應錯誤 \(st)") }
            if method == "initialize", let s = hd["mcp-session-id"] { session = s }
            if id == nil { return nil }
            return try Suno.parse(body)
        }
        throw Err(msg: "無法連到 Suno")
    }
    static func parse(_ text: String) throws -> [String: Any] {
        let t = text.trimmingCharacters(in: .whitespacesAndNewlines)
        if t.hasPrefix("{"), let j = try? JSONSerialization.jsonObject(with: Data(t.utf8)) as? [String: Any] { return j }
        var out: [String: Any]?
        for block in t.components(separatedBy: "\n\n") {
            let data = block.split(separator: "\n").filter { $0.hasPrefix("data:") }.map { $0.dropFirst(5).trimmingCharacters(in: .whitespaces) }.joined()
            if let j = try? JSONSerialization.jsonObject(with: Data(data.utf8)) as? [String: Any], j["result"] != nil || j["error"] != nil { out = j }
        }
        guard let out else { throw Err(msg: "看不懂 Suno 的回應") }
        return out
    }
    private func initialize() async throws {
        _ = try await rpc("initialize", ["protocolVersion": Suno.proto, "capabilities": [:] as [String: Any],
                                         "clientInfo": ["name": "zms-suno-lyrics-ios", "version": "1"]], id: 1)
        _ = try await rpc("notifications/initialized", [:], id: nil)
    }

    /// 只取開頭的 JSON（後面常接一段給 AI 看的說明文字）：用括號配對找到第一個完整的 JSON
    static func leading(_ raw: String) -> Any {
        let chars = Array(raw.unicodeScalars)
        guard let a = chars.firstIndex(where: { $0 == "{" || $0 == "[" }) else { return ["text": raw] }
        var depth = 0, inStr = false, esc = false
        for i in a..<chars.count {
            let c = chars[i]
            if inStr { if esc { esc = false } else if c == "\\" { esc = true } else if c == "\"" { inStr = false }; continue }
            if c == "\"" { inStr = true } else if c == "{" || c == "[" { depth += 1 } else if c == "}" || c == "]" {
                depth -= 1
                if depth == 0 {
                    var s = String.UnicodeScalarView(); s.append(contentsOf: chars[a...i])
                    if let j = try? JSONSerialization.jsonObject(with: Data(String(s).utf8)) { return j }
                    break
                }
            }
        }
        return ["text": raw]
    }

    func call(_ tool: String, _ args: [String: Any]) async throws -> Any {
        if session == nil { try await initialize() }
        guard let res = try await rpc("tools/call", ["name": tool, "arguments": args], id: Int(Date().timeIntervalSince1970 * 1000) % 1_000_000_000) else { return [:] as [String: Any] }
        if let e = res["error"] as? [String: Any] { throw Err(msg: "Suno 工具錯誤：\(e["message"] ?? "")") }
        let r = res["result"] as? [String: Any] ?? [:]
        var data: Any? = r["structuredContent"]
        if data == nil {
            let text = (r["content"] as? [[String: Any]] ?? []).filter { $0["type"] as? String == "text" }.compactMap { $0["text"] as? String }.joined(separator: "\n")
            data = Suno.leading(text.trimmingCharacters(in: .whitespacesAndNewlines))
        }
        if r["isError"] as? Bool == true {
            let o = data as? [String: Any]
            throw Err(msg: "Suno：\((o?["message"] ?? o?["error"] ?? o?["text"]).map { "\($0)" } ?? "發生錯誤")")
        }
        return data ?? [:] as [String: Any]
    }
}
