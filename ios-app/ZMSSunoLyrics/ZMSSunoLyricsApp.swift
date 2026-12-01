import SafariServices
import SwiftUI
import UIKit
import WebKit

/// 資料助秘Suno歌詞產生器 — iPhone／iPad 版
/// WKWebView 開啟 App 內建的網頁（和線上版同一份程式），由 LocalServer 在 127.0.0.1 提供。
/// 一般網頁連不到 Suno，所以 Suno 登入、Suno MCP、存 MP3／字幕交給原生程式（網頁的 window.ZSLNative）。
/// 下載的檔案存在 App 的「文件」資料夾：「檔案」App →「我的 iPhone／iPad」→「Suno歌詞產生器」。
@main
struct ZMSSunoLyricsApp: App {
    init() { LocalServer.shared.start() }

    var body: some Scene {
        WindowGroup {
            WebContainer()
                .background(Color(red: 0.953, green: 0.961, blue: 0.980))
                .ignoresSafeArea(.container, edges: .bottom)
        }
    }
}

struct WebContainer: UIViewRepresentable {
    func makeUIView(context: Context) -> WKWebView { Web.shared.view }
    func updateUIView(_ v: WKWebView, context: Context) {}
}

final class Web: NSObject, WKScriptMessageHandlerWithReply, WKNavigationDelegate, WKUIDelegate, SFSafariViewControllerDelegate {
    static let shared = Web()
    static let root = "Suno歌詞產生器"
    let view: WKWebView

    override init() {
        let cfg = WKWebViewConfiguration()
        cfg.websiteDataStore = .default()
        // 網頁的 window.ZSLNative.call(id, 方法, 參數) → 原生 → window.__zslRes(id, 成功, 結果)
        let shim = WKUserScript(source: """
            window.ZSLNative = { call: function (id, m, a) {
              window.webkit.messageHandlers.zsl.postMessage({ id: id, m: m, a: a }).then(
                function (r) { window.__zslRes(id, true, r); },
                function (e) { window.__zslRes(id, false, JSON.stringify({ error: String(e && e.message || e) })); });
            } };
            """, injectionTime: .atDocumentStart, forMainFrameOnly: true)
        cfg.userContentController.addUserScript(shim)
        // 測試用：xcrun simctl launch … -sendtest → 3 秒後把 文件/Suno歌詞產生器/送歌測試/ 的 MP3＋字幕「送到歌詞字幕編輯」（模擬器驗證兩個 App 互傳）
        if ProcessInfo.processInfo.arguments.contains("-sendtest") {
            cfg.userContentController.addUserScript(WKUserScript(source: """
                setTimeout(function () { window.ZSLNative.call('sendtest', 'to_editor', JSON.stringify({ name: '送歌測試 之一', artist: '測試',
                  mp3: 'Suno歌詞產生器/送歌測試/送歌測試 之一.mp3', ass: 'Suno歌詞產生器/送歌測試/送歌測試 之一.ass', lyrics: '第一句\\n第二句' })); }, 3000);
                window.__zslRes = window.__zslRes || function (id, ok, r) { console.log('sendtest', ok, r); };
                """, injectionTime: .atDocumentEnd, forMainFrameOnly: true))
        }
        view = WKWebView(frame: .zero, configuration: cfg)
        super.init()
        cfg.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "zsl")
        view.navigationDelegate = self
        view.uiDelegate = self
        view.isOpaque = false
        view.backgroundColor = UIColor(red: 0.953, green: 0.961, blue: 0.980, alpha: 1)
        view.scrollView.backgroundColor = view.backgroundColor
        view.allowsBackForwardNavigationGestures = false
        if #available(iOS 16.4, *) { view.isInspectable = true }
        view.load(URLRequest(url: LocalServer.shared.url))
    }

    // ------------------------------------------------------------ 網頁呼叫原生
    func userContentController(_ u: WKUserContentController, didReceive m: WKScriptMessage, replyHandler: @escaping (Any?, String?) -> Void) {
        guard let body = m.body as? [String: Any], let method = body["m"] as? String else { replyHandler(nil, "bad message"); return }
        let args = (try? JSONSerialization.jsonObject(with: Data(((body["a"] as? String) ?? "{}").utf8))) as? [String: Any] ?? [:]
        Task {
            do {
                let r = try await self.run(method, args)
                let data = try JSONSerialization.data(withJSONObject: r, options: [.fragmentsAllowed])
                replyHandler(String(decoding: data, as: UTF8.self), nil)
            } catch {
                replyHandler(nil, error.localizedDescription)
            }
        }
    }

    private func run(_ m: String, _ a: [String: Any]) async throws -> Any {
        let s = { (k: String) -> String in a[k] as? String ?? "" }
        switch m {
        case "status": return Suno.shared.status()
        case "login": return try await Suno.shared.login()
        case "logout": await Suno.shared.logout(); return [:] as [String: Any]
        case "mcp": return try await Suno.shared.call(s("tool"), a["args"] as? [String: Any] ?? [:])
        case "save_text": return try save(folder: s("folder"), name: s("name"), data: Data(s("text").utf8))
        case "save_url":
            guard let url = URL(string: s("url")), url.scheme == "https" else { throw Suno.Err(msg: "下載網址不正確") }
            let (tmp, resp) = try await URLSession.shared.download(from: url)
            if let h = resp as? HTTPURLResponse, h.statusCode >= 400 { throw Suno.Err(msg: "下載失敗（\(h.statusCode)）") }
            let data = try Data(contentsOf: tmp)
            if data.count < 10000 { throw Suno.Err(msg: "下載的檔案不完整，請再試一次") }
            return try save(folder: s("folder"), name: s("name"), data: data)
        case "share":
            let f = Web.documents.appendingPathComponent(s("path"))
            guard FileManager.default.fileExists(atPath: f.path) else { throw Suno.Err(msg: "找不到這個檔案，請重新下載") }
            await MainActor.run { self.share(f) }
            return [:] as [String: Any]
        case "open_url":
            if let u = URL(string: s("url")), u.scheme == "https" { await MainActor.run { UIApplication.shared.open(u) } }
            return [:] as [String: Any]
        case "to_editor": return try await toEditor(a)
        case "version":
            return ["version": Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "0", "platform": "ios"]
        default: throw Suno.Err(msg: "沒有這個功能：\(m)")
        }
    }

    /// 送到歌詞字幕編輯（iPhone／iPad 版 1.0.6 以上）：把 MP3＋卡拉OK字幕放進 LocalServer 的一次性寄件匣，
    /// 再用 zmslyrics://import?src=… 叫起歌詞字幕編輯；對方會馬上從 127.0.0.1 抓檔案。
    /// 切到對方 App 後這個 App 會進背景，所以先申請背景時間，讓小伺服器撐到對方抓完（最多 2 分鐘）。
    private func toEditor(_ a: [String: Any]) async throws -> Any {
        let s = { (k: String) -> String in a[k] as? String ?? "" }
        let mp3 = Web.documents.appendingPathComponent(s("mp3"))
        guard !s("mp3").isEmpty, FileManager.default.fileExists(atPath: mp3.path) else { throw Suno.Err(msg: "找不到 MP3，請先按「下載」") }
        var files = ["song.mp3": mp3]
        let ass = Web.documents.appendingPathComponent(s("ass"))
        if !s("ass").isEmpty, FileManager.default.fileExists(atPath: ass.path) { files["song.ass"] = ass }
        let meta: [String: Any] = ["name": s("name"), "artist": s("artist"), "lyrics": s("lyrics"), "from": "Suno歌詞產生器",
                                   "audio": "song.mp3", "ass": files["song.ass"] == nil ? "" : "song.ass", "files": files.keys.sorted()]
        let token = UUID().uuidString.lowercased()
        let bg = await MainActor.run { () -> UIBackgroundTaskIdentifier in
            var id = UIBackgroundTaskIdentifier.invalid
            id = UIApplication.shared.beginBackgroundTask(withName: "送到歌詞字幕編輯") { LocalServer.shared.withdraw(token) }
            return id
        }
        var ended = false
        let end = { DispatchQueue.main.async { if !ended && bg != .invalid { ended = true; UIApplication.shared.endBackgroundTask(bg) } } }
        LocalServer.shared.offer(token, meta: try JSONSerialization.data(withJSONObject: meta), files: files, done: end)
        DispatchQueue.main.asyncAfter(deadline: .now() + 120) { LocalServer.shared.withdraw(token) }
        var c = URLComponents()
        c.scheme = "zmslyrics"; c.host = "import"
        c.queryItems = [URLQueryItem(name: "src", value: "http://127.0.0.1:\(LocalServer.shared.port)/outbox/\(token)/")]
        let ok = await UIApplication.shared.open(c.url!)
        if !ok {
            LocalServer.shared.withdraw(token)
            throw Suno.Err(msg: "這台裝置還沒有安裝「資料助秘歌詞字幕編輯」1.0.6 以上版本。請先到 https://achir1015.github.io/zms-lyrics/ios/ 安裝或更新。")
        }
        return ["sent": true, "subtitle": files["song.ass"] != nil]
    }

    static var documents: URL { FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0] }
    static func clean(_ s: String) -> String {
        let bad = CharacterSet(charactersIn: "\\/:*?\"<>|").union(.controlCharacters)
        let t = s.components(separatedBy: bad).joined(separator: "_").trimmingCharacters(in: .whitespaces)
        return t.isEmpty ? "Untitled" : t
    }
    /// 存到 文件/Suno歌詞產生器/歌名/檔名（同名覆蓋）；path 是相對「文件」的路徑（分享用）
    private func save(folder: String, name: String, data: Data) throws -> [String: Any] {
        let rel = Web.root + "/" + Web.clean(folder)
        let dir = Web.documents.appendingPathComponent(rel, isDirectory: true)
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let f = dir.appendingPathComponent(Web.clean(name))
        try? FileManager.default.removeItem(at: f)
        try data.write(to: f)
        return ["path": rel + "/" + Web.clean(name), "folder": "檔案 › 我的\(UIDevice.current.userInterfaceIdiom == .pad ? " iPad" : " iPhone") › " + rel.replacingOccurrences(of: "/", with: " › "), "size": data.count]
    }

    // ------------------------------------------------------------ 分享、對話框、Safari
    func share(_ url: URL) {
        let vc = UIActivityViewController(activityItems: [url], applicationActivities: nil)
        if let pop = vc.popoverPresentationController {         // iPad 一定要指定位置
            pop.sourceView = view
            pop.sourceRect = CGRect(x: view.bounds.midX, y: view.bounds.midY, width: 1, height: 1)
            pop.permittedArrowDirections = []
        }
        presentTop(vc)
    }
    func presentTop(_ vc: UIViewController) {
        if let sf = vc as? SFSafariViewController { sf.delegate = self }
        let scene = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first
        var top = scene?.windows.first(where: { $0.isKeyWindow })?.rootViewController
        while let p = top?.presentedViewController { top = p }
        top?.present(vc, animated: true)
    }
    func safariViewControllerDidFinish(_ c: SFSafariViewController) { Suno.shared.cancelled() }

    // 外部連結（Suno 歌曲頁、GitHub、安裝頁）用 Safari 開
    func webView(_ w: WKWebView, decidePolicyFor a: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        if let u = a.request.url, u.host != "127.0.0.1", ["http", "https", "itms-services"].contains(u.scheme ?? ""), a.targetFrame?.isMainFrame != false {
            UIApplication.shared.open(u); decisionHandler(.cancel); return
        }
        decisionHandler(.allow)
    }
    func webView(_ w: WKWebView, createWebViewWith c: WKWebViewConfiguration, for a: WKNavigationAction, windowFeatures f: WKWindowFeatures) -> WKWebView? {
        if let u = a.request.url { UIApplication.shared.open(u) }
        return nil
    }
    func webView(_ w: WKWebView, runJavaScriptConfirmPanelWithMessage m: String, initiatedByFrame f: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let ac = UIAlertController(title: nil, message: m, preferredStyle: .alert)
        ac.addAction(UIAlertAction(title: "取消", style: .cancel) { _ in completionHandler(false) })
        ac.addAction(UIAlertAction(title: "確定", style: .default) { _ in completionHandler(true) })
        presentTop(ac)
    }
    func webView(_ w: WKWebView, runJavaScriptAlertPanelWithMessage m: String, initiatedByFrame f: WKFrameInfo, completionHandler: @escaping () -> Void) {
        let ac = UIAlertController(title: nil, message: m, preferredStyle: .alert)
        ac.addAction(UIAlertAction(title: "確定", style: .default) { _ in completionHandler() })
        presentTop(ac)
    }
    func webViewWebContentProcessDidTerminate(_ w: WKWebView) { w.reload() }
}
