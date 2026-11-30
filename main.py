"""資料助秘Suno歌詞產生器 — 程式進入點。

桌面版：python main.py（開一個視窗；關閉視窗時資料庫與所有工作一起停止）
網頁測試：python main.py --web 8760（只開本機伺服器，用瀏覽器開 http://127.0.0.1:8760/?k=dev）
"""
import os
import sys
import threading

if not os.environ.get("SSL_CERT_FILE"):
    try:
        import certifi
        os.environ["SSL_CERT_FILE"] = certifi.where()
    except Exception:
        pass


def _log_to_file():
    """打包版沒有主控台：錯誤寫到資料夾裡的 app.log。"""
    if getattr(sys, "frozen", False):
        from zsl.settings import data_dir
        f = open(os.path.join(data_dir(), "app.log"), "a", encoding="utf-8", buffering=1)
        sys.stdout = sys.stderr = f


class NativeApi:
    """給畫面與伺服器呼叫的電腦功能（選資料夾、選圖片、在檔案總管顯示、開網頁、叫回視窗）。"""

    def __init__(self):
        self._window = None

    def pick_folder(self, start=""):
        import webview
        r = self._window.create_file_dialog(webview.FileDialog.FOLDER, directory=start or "")
        return r[0] if r else ""

    def pick_files(self, kind="backup", multiple=False):
        import webview
        types = {"backup": ("資料庫備份 (*.sql.gz;*.sql)", "所有檔案 (*.*)")}.get(kind, ("所有檔案 (*.*)",))
        r = self._window.create_file_dialog(webview.FileDialog.OPEN, allow_multiple=bool(multiple), file_types=types)
        return list(r or [])

    def reveal(self, path):
        import subprocess
        if os.name == "nt":
            if os.path.isfile(path):
                subprocess.Popen(["explorer", "/select,", os.path.normpath(path)])
            else:
                os.startfile(path)
        elif os.path.isfile(path):
            subprocess.Popen(["open", "-R", path])
        else:
            subprocess.Popen(["open", path])
        return True

    def open_file(self, path):
        if os.name == "nt":
            os.startfile(path)
        else:
            import subprocess
            subprocess.Popen(["open", path])
        return True

    def open_url(self, url):
        import webbrowser
        if url.startswith(("https://", "http://")):
            webbrowser.open(url)
        return True

    def bring_front(self):
        try:
            self._window.restore()
            self._window.on_top = True
            self._window.on_top = False
        except Exception:
            pass
        return True


def run_web(port):
    if sys.stdout is None:                     # 打包版沒有主控台
        _log_to_file()
    os.environ.setdefault("ZSL_KEY", "dev")
    from zsl import server
    server.KEY = os.environ["ZSL_KEY"]
    threading.Thread(target=server.start_database, daemon=True).start()
    srv = server.serve(port)
    print("http://127.0.0.1:%d/?k=%s" % (srv.server_address[1], server.KEY), flush=True)
    try:
        threading.Event().wait()
    except KeyboardInterrupt:
        pass
    finally:
        server.stop_database()


def run_desktop():
    from zsl import APP_NAME, single
    if not single.acquire():
        single.activate_existing()
        sys.exit(0)
    _log_to_file()
    if getattr(sys, "frozen", False) and os.name == "nt":
        try:
            import ctypes
            ctypes.windll.shell32.SetCurrentProcessExplicitAppUserModelID("ZMS.SunoLyrics")
        except Exception:
            pass
    import webview
    from zsl import server
    from zsl.studio import Studio
    threading.Thread(target=server.start_database, daemon=True).start()
    srv = server.serve(0)
    url = "http://127.0.0.1:%d/?k=%s" % (srv.server_address[1], server.KEY)
    api = NativeApi()
    win = webview.create_window(APP_NAME, url, js_api=api, width=1360, height=880, min_size=(1000, 660),
                                background_color="#10161f", text_select=True, maximized=True)
    api._window = win
    server.STATE["native"] = api
    server.STATE["quit"] = lambda: win.destroy()

    def on_closed():
        # 關閉視窗＝停止所有工作（Suno 等待、下載、送字幕）與資料庫
        Studio.cancel_all()
        srv.shutdown()
        server.stop_database()

    win.events.closed += on_closed
    from zsl.settings import data_dir
    webview.start(gui="edgechromium" if os.name == "nt" else None, private_mode=False,
                  storage_path=os.path.join(data_dir(), "webview"), debug=bool(os.environ.get("ZSL_DEBUG")))
    server.stop_database()
    os._exit(0)


if __name__ == "__main__":
    if "--web" in sys.argv:
        i = sys.argv.index("--web")
        run_web(int(sys.argv[i + 1]) if len(sys.argv) > i + 1 else 8760)
    else:
        run_desktop()
