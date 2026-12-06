"""从 public/icons/logo-icon-1024x1024.png 重新生成 Android 启动图标（legacy / round / adaptive 前景）

背景色与 values/ic_launcher_background.xml 保持一致（#FFFFFF）；logo 全程等比缩放，内容框对齐到
整数像素并严格居中；所有形状在 8 倍超采样画布上合成后用 box 采样缩小，圆形与斜边无锯齿
"""

import math
import os

import numpy as np
from PIL import Image, ImageChops, ImageColor, ImageDraw

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
RES = os.path.join(ROOT, "android", "app", "src", "main", "res")
SOURCE_LOGO = os.path.join(ROOT, "public", "icons", "logo-icon-1024x1024.png")

# 与 values/ic_launcher_background.xml 的 @color/ic_launcher_background 一致
BACKGROUND_COLOR = "#FFFFFF"

# 超采样倍数，合成后按 box 采样缩小；8 倍足以让圆形与斜边看不出锯齿
SUPERSAMPLE = 8

# 内容框宽高比误差上限（相对源 logo），整数像素网格下该范围内总有解
MAX_ASPECT_ERROR = 0.009

# legacy 内容高度占画布 13/16，宽度由源 logo 宽高比推出（约 70.8%），宽高均落在 70%~82%
LEGACY_CONTENT_HEIGHT_RATIO = 13 / 16

# 圆形图标内容高度占画布 10/16，内容外接圆约 82.7%，仍完全落在 100% 背景圆内
ROUND_CONTENT_HEIGHT_RATIO = 10 / 16

# 自适应前景安全区：108dp 画布中心直径 66dp 的圆，内容外接圆不得超过（再留 0.5% 余量）
ADAPTIVE_SAFE_CIRCLE_RATIO = 66 / 108 * 0.995

# 自适应前景内容高度起始比例，实际值受安全区外接圆约束收紧
ADAPTIVE_CONTENT_HEIGHT_RATIO = 0.456

# 自适应前景内容宽度占画布上限
ADAPTIVE_MAX_WIDTH_RATIO = 0.62

DENSITIES = [("mdpi", 48), ("hdpi", 72), ("xhdpi", 96), ("xxhdpi", 144), ("xxxhdpi", 192)]


def load_logo():
    """裁掉源 logo 的透明留白

    @returns (logo 图像, 内容宽高比)
    """
    logo = Image.open(SOURCE_LOGO).convert("RGBA")
    box = logo.getchannel("A").getbbox()
    if box is None:
        raise ValueError("源 logo 全透明，无法定位内容")
    logo = logo.crop(box)
    return logo, logo.size[0] / logo.size[1]


def resize_premultiplied(image, size):
    """按预乘 alpha 重采样，避免透明区 RGB=0 在斜边留下暗边

    @param image - 源图像（RGBA）
    @param size - 目标尺寸
    @returns 重采样后的 RGBA 图像
    """
    source = np.asarray(image, dtype=np.float32)
    alpha = source[:, :, 3] / 255.0
    premultiplied = Image.fromarray(
        (source[:, :, :3] * alpha[:, :, None]).astype(np.uint8), "RGB"
    ).resize(size, Image.Resampling.LANCZOS)
    alpha_layer = image.getchannel("A").resize(size, Image.Resampling.LANCZOS)

    prem = np.asarray(premultiplied, dtype=np.float32)
    out_alpha = np.asarray(alpha_layer, dtype=np.float32) / 255.0
    result = np.zeros((size[1], size[0], 4), dtype=np.uint8)
    visible = out_alpha > 0
    unpremultiplied = np.zeros_like(prem)
    unpremultiplied[visible] = np.clip(prem[visible] / out_alpha[visible][:, None], 0, 255)
    result[:, :, :3] = unpremultiplied.astype(np.uint8)
    result[:, :, 3] = np.clip(out_alpha * 255, 0, 255).astype(np.uint8)
    return Image.fromarray(result, "RGBA")


def pick_content_box(size, aspect, height_ratio, is_valid):
    """在整数像素网格上挑内容框：从目标高度向下找，取满足约束且比例误差合格的最大框

    @param size - 目标画布边长（px）
    @param aspect - 源 logo 内容宽高比
    @param height_ratio - 期望的内容高度占画布比例
    @param is_valid - 像素级约束 (width, height, size) -> bool
    @returns (内容宽, 内容高)，单位为最终像素
    """
    target = max(4, round(height_ratio * size))
    for height in range(target, max(3, target - 16), -1):
        width = round(height * aspect)
        if width < 3:
            continue
        if abs(width / height - aspect) / aspect > MAX_ASPECT_ERROR:
            continue
        if not is_valid(width, height, size):
            continue
        return width, height
    raise ValueError(f"{size}px 画布上找不到符合约束的内容框")


def compose(size, logo, box, background, circle_plate=False):
    """在 8 倍超采样画布上合成图标

    @param size - 输出边长（px）
    @param logo - 已裁紧的 logo 图像
    @param box - (内容宽, 内容高) 最终像素尺寸
    @param background - 背景色；None 表示透明背景
    @param circle_plate - 是否把背景裁剪成内切圆
    @returns 输出尺寸的 RGBA 图像
    """
    canvas_size = size * SUPERSAMPLE
    canvas = Image.new("RGBA", (canvas_size, canvas_size), (0, 0, 0, 0))
    if background is not None:
        canvas = Image.alpha_composite(canvas, Image.new("RGBA", canvas.size, background))

    width, height = box[0] * SUPERSAMPLE, box[1] * SUPERSAMPLE
    artwork = resize_premultiplied(logo, (width, height))

    # 贴图位置对齐到超采样网格，内容正好落在整数像素框内；否则半像素偏移会让减少时多出一行/列
    canvas.alpha_composite(
        artwork,
        (
            (canvas_size - width) // (2 * SUPERSAMPLE) * SUPERSAMPLE,
            (canvas_size - height) // (2 * SUPERSAMPLE) * SUPERSAMPLE,
        ),
    )

    if circle_plate:
        mask = Image.new("L", canvas.size, 0)
        ImageDraw.Draw(mask).ellipse((0, 0, canvas_size - 1, canvas_size - 1), fill=255)
        canvas.putalpha(ImageChops.multiply(canvas.getchannel("A"), mask))

    return canvas.reduce(SUPERSAMPLE)


def save(image, path):
    """保存 PNG 并校验体积不超过 100 KB

    @param image - 待保存图像
    @param path - 目标路径
    @returns 文件字节数
    """
    image.save(path, optimize=True)
    saved = os.path.getsize(path)
    if saved > 100 * 1024:
        raise ValueError(f"{path} 体积 {saved} 字节，超过 100 KB")
    return saved


def main():
    logo, aspect = load_logo()
    print(f"source logo: aspect={aspect:.5f} crop={logo.size[0]}x{logo.size[1]}")

    legacy_valid = lambda w, h, s: 0.70 <= w / s <= 0.82 and 0.70 <= h / s <= 0.82
    round_valid = lambda w, h, s: math.hypot(w, h) / s <= 0.835
    adaptive_valid = lambda w, h, s: (
        math.hypot(w, h) / s <= ADAPTIVE_SAFE_CIRCLE_RATIO and w / s <= ADAPTIVE_MAX_WIDTH_RATIO
    )

    for density, size in DENSITIES:
        for name, circle, ratio, valid in (
            ("ic_launcher", False, LEGACY_CONTENT_HEIGHT_RATIO, legacy_valid),
            ("ic_launcher_round", True, ROUND_CONTENT_HEIGHT_RATIO, round_valid),
        ):
            box = pick_content_box(size, aspect, ratio, valid)
            path = os.path.join(RES, f"mipmap-{density}", f"{name}.png")
            saved = save(compose(size, logo, box, ImageColor.getrgb(BACKGROUND_COLOR), circle), path)
            print(
                f"mipmap-{density}/{name}.png {size}x{size} content={box[0]}x{box[1]} "
                f"fill={box[0] / size:.4f}x{box[1] / size:.4f} "
                f"circle={math.hypot(*box) / size:.4f} bytes={saved}"
            )

        foreground_size = size * 108 // 48
        box = pick_content_box(
            foreground_size, aspect, ADAPTIVE_CONTENT_HEIGHT_RATIO, adaptive_valid
        )
        path = os.path.join(RES, f"mipmap-{density}", "ic_launcher_foreground.png")
        saved = save(compose(foreground_size, logo, box, None), path)
        print(
            f"mipmap-{density}/ic_launcher_foreground.png "
            f"{foreground_size}x{foreground_size} content={box[0]}x{box[1]} "
            f"fill={box[0] / foreground_size:.4f}x{box[1] / foreground_size:.4f} "
            f"circle={math.hypot(*box) / foreground_size:.4f} bytes={saved}"
        )


if __name__ == "__main__":
    main()
