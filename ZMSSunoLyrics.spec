# -*- mode: python ; coding: utf-8 -*-
# 資料助秘Suno歌詞產生器：ZMSSunoLyrics.exe（視窗程式）
# 建置：python tools\build_windows.py
import importlib.util
import sys
from PyInstaller.utils.hooks import collect_all, collect_data_files

MAC = sys.platform == 'darwin'

datas = [('app', 'app')]
binaries = []
hiddenimports = ['pymysql', 'certifi', 'anthropic']
for pkg in ('webview', 'clr_loader', 'pythonnet', 'anthropic'):
    if importlib.util.find_spec(pkg) is None:          # Mac 不需要 pythonnet
        continue
    d, b, h = collect_all(pkg)
    datas += d; binaries += b; hiddenimports += h
datas += collect_data_files('certifi')
EXCL = ['tkinter', 'test', 'PIL', 'torch', 'matplotlib', 'IPython', 'jupyter', 'edge_tts', 'numpy']

a = Analysis(['main.py'], pathex=[], binaries=binaries, datas=datas, hiddenimports=hiddenimports,
             hookspath=[], hooksconfig={}, runtime_hooks=[], excludes=EXCL, noarchive=False, optimize=0)
WINOPT = {} if MAC else dict(version='build/version.txt', icon=['packaging/icon.ico'])
pyz = PYZ(a.pure)
exe = EXE(pyz, a.scripts, [], exclude_binaries=True, name='ZMSSunoLyrics', debug=False, bootloader_ignore_signals=False,
          strip=False, upx=False, console=False, disable_windowed_traceback=False, argv_emulation=False, target_arch=None,
          codesign_identity=None, entitlements_file=None, **WINOPT)
coll = COLLECT(exe, a.binaries, a.datas, strip=False, upx=False, upx_exclude=[], name='ZMSSunoLyrics')

if MAC:
    app = BUNDLE(coll, name='ZMSSunoLyrics.app', icon='build-mac/icon.icns', bundle_identifier='com.achir.zmssunolyrics')
