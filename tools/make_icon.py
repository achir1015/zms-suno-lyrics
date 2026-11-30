"""產生程式圖示：app/assets/icon.png（1024）、icon-256.png、icon-180.png、packaging/icon.ico。

和線上版同一套「竹簡歌譜」：漸層藍圓角方塊，中間一張宣紙白歌詞箋（分段歌詞線）蓋朱紅印章「詞」，
旁邊白色音符；上方「Suno歌詞產生器」標題列，左下角「資料助秘」標籤。
用法：python tools/make_icon.py（需要 Pillow）
"""
import os

from PIL import Image, ImageDraw, ImageFilter, ImageFont

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
S = 1024


def font(size, bold=True):
    for p in ((r"C:\Windows\Fonts\msjhbd.ttc" if bold else r"C:\Windows\Fonts\msjh.ttc"),
              "/System/Library/Fonts/PingFang.ttc"):
        try:
            return ImageFont.truetype(p, size)
        except Exception:
            continue
    return ImageFont.load_default()


def shadow(img, draw_fn, blur=18, alpha=120, offset=(10, 16)):
    sh = Image.new("RGBA", img.size, (0, 0, 0, 0))
    draw_fn(ImageDraw.Draw(sh), offset, (0, 0, 0, alpha))
    return Image.alpha_composite(img, sh.filter(ImageFilter.GaussianBlur(blur)))


def main():
    img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    grad = Image.new("RGBA", (S, S))
    gd = ImageDraw.Draw(grad)
    a, b, c = (22, 61, 143), (31, 98, 196), (63, 160, 234)
    for i in range(2 * S):                                  # 斜向漸層 #163d8f → #1f62c4 → #3fa0ea
        t = i / (2 * S)
        col = tuple(int(a[k] + (b[k] - a[k]) * t / .55) if t < .55 else int(b[k] + (c[k] - b[k]) * (t - .55) / .45)
                    for k in range(3))
        gd.line([(i, 0), (i - S, S)], fill=col + (255,), width=2)
    mask = Image.new("L", (S, S), 0)
    ImageDraw.Draw(mask).rounded_rectangle([40, 40, S - 40, S - 40], radius=220, fill=255)
    img.paste(grad, (0, 0), mask)
    gloss = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    ImageDraw.Draw(gloss).ellipse([-200, -520, S + 200, 420], fill=(255, 255, 255, 26))
    img = Image.alpha_composite(img, Image.composite(gloss, Image.new("RGBA", (S, S)), mask))

    # 歌詞箋（微微傾斜的宣紙）
    sheet = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    sd = ImageDraw.Draw(sheet)
    x0, y0, x1, y1 = 250, 300, 690, 860
    sd.rounded_rectangle([x0, y0, x1, y1], radius=34, fill=(253, 252, 246, 255))
    for x in range(x0 + 46, x1, 46):                        # 直向竹簡格線
        sd.line([(x, y0 + 20), (x, y1 - 20)], fill=(226, 234, 248, 255), width=3)
    sd.rounded_rectangle([x0 + 44, y0 + 50, x0 + 300, y0 + 84], radius=14, fill=(27, 36, 31, 255))   # 歌名
    rows = [(118, 330), (168, 300), (218, 340), (268, 280), (350, 320), (400, 290), (450, 340), (500, 260)]
    for yy, w in rows:                                      # 分段歌詞
        sd.rounded_rectangle([x0 + 44, y0 + yy, x0 + 44 + w, y0 + yy + 20], radius=10, fill=(120, 140, 175, 255))
    sd.rounded_rectangle([x0 + 44, y0 + 310, x0 + 200, y0 + 330], radius=10, fill=(63, 160, 234, 255))  # [Chorus] 標籤
    sheet = sheet.rotate(-6, resample=Image.BICUBIC, center=(470, 580))
    sh = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    sh.paste((0, 0, 0, 110), (0, 0), sheet.split()[3])
    img = Image.alpha_composite(img, Image.composite(sh.filter(ImageFilter.GaussianBlur(20)).transform(
        (S, S), Image.AFFINE, (1, 0, -12, 0, 1, -20)), Image.new("RGBA", (S, S)), mask))
    img = Image.alpha_composite(img, sheet)

    # 朱紅印章「詞」
    seal = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    ld = ImageDraw.Draw(seal)
    ld.rounded_rectangle([560, 640, 770, 850], radius=26, fill=(210, 58, 42, 255))
    ld.rounded_rectangle([578, 658, 752, 832], radius=18, outline=(255, 230, 220, 255), width=6)
    ld.text((665, 742), "詞", font=font(140), fill=(255, 255, 255, 255), anchor="mm")
    seal = seal.rotate(8, resample=Image.BICUBIC, center=(665, 745))
    img = shadow(img, lambda d, o, f: d.rounded_rectangle([560 + o[0], 640 + o[1], 770 + o[0], 850 + o[1]], radius=26, fill=f),
                 blur=12, alpha=110, offset=(6, 10))
    img = Image.alpha_composite(img, seal)

    # 白色音符
    def note(d, o, f):
        x, y = 760 + o[0], 330 + o[1]
        d.polygon([(x - 6, y - 40), (x + 150, y - 82), (x + 150, y - 36), (x - 6, y + 6)], fill=f)
        d.rectangle([x - 6, y - 40, x + 20, y + 250], fill=f)
        d.rectangle([x + 124, y - 82, x + 150, y + 205], fill=f)
        d.ellipse([x - 92, y + 205, x + 20, y + 290], fill=f)
        d.ellipse([x + 38, y + 162, x + 150, y + 247], fill=f)
    img = shadow(img, note, blur=16, alpha=110)
    note(ImageDraw.Draw(img), (0, 0), (255, 255, 255, 255))

    # 標題列「Suno歌詞產生器」
    img = shadow(img, lambda dd, o, fl: dd.rounded_rectangle([110 + o[0], 96 + o[1], 914 + o[0], 236 + o[1]], radius=50, fill=fl),
                 blur=14, alpha=90)
    d = ImageDraw.Draw(img)
    d.rounded_rectangle([110, 96, 914, 236], radius=50, fill=(14, 40, 100, 255), outline=(140, 200, 255, 255), width=6)
    d.text((512, 164), "Suno歌詞產生器", font=font(84), fill=(255, 255, 255, 255), anchor="mm")
    # 左下「資料助秘」
    d.rounded_rectangle([96, 872, 470, 962], radius=34, fill=(255, 255, 255, 240))
    d.text((283, 915), "資料助秘", font=font(56), fill=(22, 61, 143, 255), anchor="mm")

    out = os.path.join(HERE, "app", "assets")
    os.makedirs(out, exist_ok=True)
    img.save(os.path.join(out, "icon.png"))
    img.resize((256, 256), Image.LANCZOS).save(os.path.join(out, "icon-256.png"))
    img.resize((180, 180), Image.LANCZOS).save(os.path.join(out, "icon-180.png"))
    os.makedirs(os.path.join(HERE, "packaging"), exist_ok=True)
    img.save(os.path.join(HERE, "packaging", "icon.ico"), sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
    print("ok")


if __name__ == "__main__":
    main()
