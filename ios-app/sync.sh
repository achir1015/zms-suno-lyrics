#!/bin/bash
# 把線上版網頁（repo 根目錄的 index.html、js/、icons/…）複製到 ios-app/web，版本號跟著 zsl/__init__.py，再產生 Xcode 專案。
# 在 Mac 上執行：bash ios-app/sync.sh
set -e
cd "$(dirname "$0")"
rm -rf web && mkdir web
for f in index.html manifest.webmanifest favicon.ico sw.js js icons; do cp -R "../$f" web/; done
V=$(python3 -c 'import re;print(re.search(r"APP_VERSION\s*=\s*\"([^\"]+)\"", open("../zsl/__init__.py", encoding="utf-8").read()).group(1))')
B=$(python3 -c "a,b,c=(int(x) for x in '$V'.split('.'));print(a*10000+b*100+c)")
sed -i '' "s/MARKETING_VERSION: \".*\"/MARKETING_VERSION: \"$V\"/; s/CURRENT_PROJECT_VERSION: \".*\"/CURRENT_PROJECT_VERSION: \"$B\"/" project.yml
XG=$(command -v xcodegen || echo /usr/local/bin/xcodegen)
"$XG" generate --quiet
echo "web ok, version $V ($B)"
