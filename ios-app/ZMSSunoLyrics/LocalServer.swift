import Foundation
import Network

/// App 內的小型網頁伺服器（只聽 127.0.0.1）：提供 App 裡的 web 資料夾（和線上版同一份網頁），
/// 另外接 Suno 登入後轉回來的 /oauth/suno?code=…&state=…（交給 Suno.shared 換權杖）。
/// 固定埠號（和資料助秘／小柯系列其他 App 錯開），網頁的 localStorage（作品紀錄、規則）綁在這個網址上。
final class LocalServer {
    static let shared = LocalServer()
    static let isolation = ""
    private(set) var port: UInt16 = 48651
    private var listener: NWListener?
    private let queue = DispatchQueue(label: "zsl.server", attributes: .concurrent)
    private let root = Bundle.main.url(forResource: "web", withExtension: nil)!

    var url: URL { URL(string: "http://127.0.0.1:\(port)/index.html")! }

    // ------------------------------------------------------------ 送歌給歌詞字幕編輯（見 Web.toEditor）
    // 一次性的「寄件匣」：/outbox/<隨機代號>/meta.json、song.mp3、song.ass；對方抓完會打 /outbox/<代號>/done
    private struct Parcel { let meta: Data; let files: [String: URL]; let done: () -> Void }
    private var parcels: [String: Parcel] = [:]
    private let lock = NSLock()
    func offer(_ token: String, meta: Data, files: [String: URL], done: @escaping () -> Void) {
        lock.lock(); parcels[token] = Parcel(meta: meta, files: files, done: done); lock.unlock()
    }
    func withdraw(_ token: String) {
        lock.lock(); let p = parcels.removeValue(forKey: token); lock.unlock()
        p?.done()
    }
    private func parcel(_ token: String) -> Parcel? { lock.lock(); defer { lock.unlock() }; return parcels[token] }

    func start() {
        for p in [UInt16(48651), 48652, 48653, 0] {
            do {
                let params = NWParameters.tcp
                params.requiredLocalEndpoint = NWEndpoint.hostPort(host: "127.0.0.1", port: NWEndpoint.Port(rawValue: p)!)
                params.allowLocalEndpointReuse = true
                let l = try NWListener(using: params)
                let ready = DispatchSemaphore(value: 0)
                var ok = false
                l.stateUpdateHandler = { st in
                    switch st {
                    case .ready: ok = true; ready.signal()
                    case .failed, .cancelled: ready.signal()
                    default: break
                    }
                }
                l.newConnectionHandler = { [weak self] c in self?.handle(c) }
                l.start(queue: queue)
                _ = ready.wait(timeout: .now() + 2)
                if ok { listener = l; port = l.port?.rawValue ?? p; return }
                l.cancel()
            } catch { continue }
        }
    }

    private func handle(_ c: NWConnection) {
        c.start(queue: queue)
        var buf = Data()
        var head: String?
        var bodyStart = 0
        var need = 0
        func read() {
            c.receive(minimumIncompleteLength: 1, maximumLength: 1 << 20) { [weak self] data, _, done, err in
                guard let self else { return }
                if let data { buf.append(data) }
                if head == nil, let end = buf.range(of: Data("\r\n\r\n".utf8)) {
                    head = String(decoding: buf[..<end.lowerBound], as: UTF8.self)
                    bodyStart = end.upperBound
                    for l in head!.components(separatedBy: "\r\n") where l.lowercased().hasPrefix("content-length:") {
                        need = Int(l.dropFirst(15).trimmingCharacters(in: .whitespaces)) ?? 0
                    }
                }
                if let h = head, buf.count - bodyStart >= need {
                    self.respond(c, head: h, body: need > 0 ? buf.subdata(in: bodyStart..<(bodyStart + need)) : Data())
                } else if done || err != nil || (head == nil && buf.count > 1_000_000) {
                    c.cancel()
                } else { read() }
            }
        }
        read()
    }

    private func respond(_ c: NWConnection, head: String, body reqBody: Data) {
        let lines = head.components(separatedBy: "\r\n")
        let parts = (lines.first ?? "").split(separator: " ")
        let method = parts.first.map(String.init) ?? "GET"
        var path = parts.count > 1 ? String(parts[1]) : "/"
        var query = ""
        if let q = path.firstIndex(of: "?") { query = String(path[path.index(after: q)...]); path = String(path[..<q]) }
        path = path.removingPercentEncoding ?? path

        if path == "/oauth/suno" {
            var q: [String: String] = [:]
            for kv in query.split(separator: "&") {
                let p = kv.split(separator: "=", maxSplits: 1).map { String($0).replacingOccurrences(of: "+", with: " ").removingPercentEncoding ?? String($0) }
                if p.count == 2 { q[p[0]] = p[1] }
            }
            DispatchQueue.main.async { Suno.shared.callback(q) }
            let html = "<!DOCTYPE html><html><head><meta charset=utf-8><meta name=viewport content='width=device-width'></head><body style='font-family:-apple-system;text-align:center;padding:60px 20px'><h2>✅ 已收到 Suno 授權</h2><p>正在回到 App…</p></body></html>"
            let b = Data(html.utf8)
            send(c, "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: \(b.count)\r\nConnection: close\r\n\r\n", b)
            return
        }

        if path.hasPrefix("/outbox/") {
            let seg = path.split(separator: "/").map(String.init)          // ["outbox", 代號, 檔名]
            guard seg.count == 3, let p = parcel(seg[1]) else {
                send(c, "HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n", nil); return
            }
            if seg[2] == "done" {
                withdraw(seg[1])
                send(c, "HTTP/1.1 200 OK\r\nContent-Length: 0\r\nConnection: close\r\n\r\n", nil); return
            }
            let body = seg[2] == "meta.json" ? p.meta : p.files[seg[2]].flatMap { try? Data(contentsOf: $0) }
            guard let body else { send(c, "HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n", nil); return }
            send(c, "HTTP/1.1 200 OK\r\nContent-Type: \(Self.mime((seg[2] as NSString).pathExtension.lowercased()))\r\nContent-Length: \(body.count)\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n", body)
            return
        }

        if path.hasSuffix("/") { path += "index.html" }
        var range: String?
        for l in lines.dropFirst() where l.lowercased().hasPrefix("range:") { range = l.dropFirst(6).trimmingCharacters(in: .whitespaces) }

        guard !path.contains(".."), let body = try? Data(contentsOf: root.appendingPathComponent(String(path.dropFirst())), options: .mappedIfSafe) else {
            send(c, "HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n", nil)
            return
        }
        let type = Self.mime((path as NSString).pathExtension.lowercased())
        let total = body.count
        if let range, range.hasPrefix("bytes="), total > 0 {
            let spec = range.dropFirst(6).split(separator: ",").first.map(String.init) ?? ""
            let se = spec.split(separator: "-", omittingEmptySubsequences: false).map { String($0).trimmingCharacters(in: .whitespaces) }
            var start = 0, end = total - 1
            if se.count == 2 {
                if se[0].isEmpty, let n = Int(se[1]) { start = max(0, total - n) }
                else { start = Int(se[0]) ?? 0; if let e = Int(se[1]) { end = min(e, total - 1) } }
            }
            if start > end || start >= total {
                send(c, "HTTP/1.1 416 Range Not Satisfiable\r\nContent-Range: bytes */\(total)\r\nContent-Length: 0\r\nConnection: close\r\n\r\n", nil)
                return
            }
            let h = "HTTP/1.1 206 Partial Content\r\nContent-Type: \(type)\r\nAccept-Ranges: bytes\r\nContent-Range: bytes \(start)-\(end)/\(total)\r\nContent-Length: \(end - start + 1)\r\nCache-Control: no-store\r\n\(LocalServer.isolation)Connection: close\r\n\r\n"
            send(c, h, body.subdata(in: start..<(end + 1)))
            return
        }
        let h = "HTTP/1.1 200 OK\r\nContent-Type: \(type)\r\nAccept-Ranges: bytes\r\nContent-Length: \(total)\r\nCache-Control: no-store\r\n\(LocalServer.isolation)Connection: close\r\n\r\n"
        send(c, h, body)
    }

    private func send(_ c: NWConnection, _ head: String, _ body: Data?) {
        var out = Data(head.utf8)
        if let body { out.append(body) }
        c.send(content: out, completion: .contentProcessed { _ in c.cancel() })
    }

    static func mime(_ ext: String) -> String {
        switch ext {
        case "html": return "text/html; charset=utf-8"
        case "js", "mjs": return "text/javascript; charset=utf-8"
        case "css": return "text/css; charset=utf-8"
        case "json": return "application/json; charset=utf-8"
        case "webmanifest": return "application/manifest+json"
        case "svg": return "image/svg+xml"
        case "png": return "image/png"
        case "jpg", "jpeg": return "image/jpeg"
        case "webp": return "image/webp"
        case "gif": return "image/gif"
        case "mp3": return "audio/mpeg"
        case "m4a": return "audio/mp4"
        case "mp4": return "video/mp4"
        case "wav": return "audio/wav"
        case "lua": return "text/plain; charset=utf-8"
        case "ico": return "image/x-icon"
        case "pdf": return "application/pdf"
        case "zip": return "application/zip"
        case "ttf": return "font/ttf"
        case "woff2": return "font/woff2"
        case "wasm": return "application/wasm"
        default: return "application/octet-stream"
        }
    }
}
