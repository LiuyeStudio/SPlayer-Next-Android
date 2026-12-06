"""校验 Android 启动图标资源的尺寸、宽高比、居中度与安全区，并输出对照图

用法：python scripts/check-android-icons.py [--dir 图标目录] [--grid 对照图路径] [--report 文本报告]
默认检查 android/app/src/main/res；--dir 指向 scripts/out/before-icons 可复算修复前的数据
"""

import argparse
import math
import os
import re

import numpy as np
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
RES = os.path.join(ROOT, "android", "app", "src", "main", "res")
SOURCE_LOGO = os.path.join(ROOT, "public", "icons", "logo-icon-1024x1024.png")
OUT_DIR = os.path.join(ROOT, "scripts", "out")

DENSITIES = [("mdpi", 48), ("hdpi", 72), ("xhdpi", 96), ("xxhdpi", 144), ("xxxhdpi", 192)]
VARIANTS = ["ic_launcher", "ic_launcher_round", "ic_launcher_foreground"]

# 判定阈值
MAX_ASPECT_DEVIATION = 0.01
MAX_DISK_DEVIATION = 0.025
MAX_CENTER_OFFSET_PX = 1.0
LEGACY_FILL_RANGE = (0.70, 0.82)
ROUND_MAX_DIM_RATIO = 0.63
ADAPTIVE_MAX_WIDTH_RATIO = 0.62
ADAPTIVE_SAFE_CIRCLE_RATIO = 66 / 108
MAX_BYTES = 100 * 1024

WHITE = (255, 255, 255)


def source_aspect():
    """返回源 logo 的内容宽高比

    @returns 内容宽 / 内容高
    """
    logo = Image.open(SOURCE_LOGO).convert("RGBA")
    box = logo.getchannel("A").getbbox()
    return (box[2] - box[0]) / (box[3] - box[1])


def resolve(res_dir, density, variant):
    """定位某个密度的图标文件，兼容 mipmap-xxx 与 xxx 两种目录命名

    @param res_dir - 图标根目录
    @param density - 密度名
    @param variant - 变体名
    @returns 文件路径
    """
    for folder in (f"mipmap-{density}", density):
        path = os.path.join(res_dir, folder, f"{variant}.png")
        if os.path.exists(path):
            return path
    return os.path.join(res_dir, f"mipmap-{density}", f"{variant}.png")


def load_mask(path):
    """返回 (图像, 内容蒙版)；透明背景用 alpha 判定，不透明背景用与白底的色差判定

    @param path - PNG 路径
    @returns (RGBA 图像, bool 蒙版)
    """
    image = Image.open(path).convert("RGBA")
    pixels = np.asarray(image, dtype=np.int16)
    alpha = pixels[:, :, 3]
    background = np.array(WHITE, dtype=np.int16)
    distance = np.abs(pixels[:, :, :3] - background).sum(axis=2)
    mask = (distance > 24) & (alpha > 8)
    return image, mask


def measure_disk(image):
    """单独量品牌红圆盘的宽高比，用于独立于 alpha 蒙版地确认没有被纵向拉伸

    @param image - RGBA 图像
    @returns 圆盘 bbox 宽高比；没有红像素时返回 0
    """
    pixels = np.asarray(image, dtype=np.int16)
    red = (
        (pixels[:, :, 0] > 180)
        & (pixels[:, :, 1] < 140)
        & (pixels[:, :, 2] < 140)
        & (pixels[:, :, 3] > 128)
    )
    rows, cols = np.nonzero(red)
    if len(cols) == 0:
        return 0.0
    return (cols.max() - cols.min() + 1) / (rows.max() - rows.min() + 1)


def measure(path, aspect):
    """计算单个图标的全部验收指标

    @param path - PNG 路径
    @param aspect - 源 logo 宽高比
    @returns 指标字典
    """
    image, mask = load_mask(path)
    width, height = image.size
    rows, cols = np.nonzero(mask)
    result = {
        "path": path,
        "size": (width, height),
        "bytes": os.path.getsize(path),
        "mode": Image.open(path).mode,
    }
    if len(cols) == 0:
        result["empty"] = True
        return result

    x0, x1 = int(cols.min()), int(cols.max()) + 1
    y0, y1 = int(rows.min()), int(rows.max()) + 1
    box_w, box_h = x1 - x0, y1 - y0
    alpha = np.asarray(image, dtype=np.uint8)[:, :, 3]
    result.update(
        {
            "empty": False,
            "bbox": (x0, y0, x1, y1),
            "box": (box_w, box_h),
            "ratio": box_w / box_h,
            "aspect_deviation": abs(box_w / box_h - aspect) / aspect,
            "fill_w": box_w / width,
            "fill_h": box_h / height,
            "offset": ((x0 + x1) / 2 - width / 2, (y0 + y1) / 2 - height / 2),
            "circle_ratio": math.hypot(box_w, box_h) / width,
            "max_radius_ratio": float(np.hypot(cols - width / 2, rows - height / 2).max() / width),
            "edge_margin": min(x0, y0, width - x1, height - y1),
            "corner_alpha": int(alpha[0, 0]),
            "disk_ratio": measure_disk(image),
            "center_alpha": int(alpha[height // 2, width // 2]),
            "border_alpha_max": int(
                max(alpha[0].max(), alpha[-1].max(), alpha[:, 0].max(), alpha[:, -1].max())
            ),
        }
    )
    return result


def judge(variant, metrics, size):
    """按变体规则给出问题列表，空列表表示通过

    @param variant - ic_launcher / ic_launcher_round / ic_launcher_foreground
    @param metrics - measure 结果
    @param size - 期望画布边长
    @returns 问题描述列表
    """
    issues = []
    width, height = metrics["size"]
    if (width, height) != (size, size):
        issues.append("画布 %dx%d 应为 %dx%d" % (width, height, size, size))
    if metrics["mode"] != "RGBA":
        issues.append("色彩模式 %s 应为 RGBA" % metrics["mode"])
    if metrics["bytes"] > MAX_BYTES:
        issues.append("体积 %d 超过 100 KB" % metrics["bytes"])
    if metrics["empty"]:
        issues.append("内容为空")
        return issues

    if metrics["aspect_deviation"] > MAX_ASPECT_DEVIATION:
        issues.append("宽高比偏差 %.2f%% 超过 1%%" % (metrics["aspect_deviation"] * 100))
    if abs(metrics.get("disk_ratio", 0.0) - 1.0) > MAX_DISK_DEVIATION:
        issues.append("红圆盘宽高比 %.4f 偏离 1 超过 2%%" % metrics.get("disk_ratio", 0.0))
    if max(abs(metrics["offset"][0]), abs(metrics["offset"][1])) > MAX_CENTER_OFFSET_PX:
        issues.append("居中偏移 %.2f,%.2f 超过 1px" % metrics["offset"])
    if metrics["edge_margin"] < 1:
        issues.append("内容触达画布边缘")

    if variant == "ic_launcher":
        low, high = LEGACY_FILL_RANGE
        if not low <= metrics["fill_w"] <= high:
            issues.append("内容宽 %.1f%% 不在 70%%~82%%" % (metrics["fill_w"] * 100))
        if not low <= metrics["fill_h"] <= high:
            issues.append("内容高 %.1f%% 不在 70%%~82%%" % (metrics["fill_h"] * 100))
        if metrics["corner_alpha"] != 255:
            issues.append("legacy 背景未铺满画布")
    elif variant == "ic_launcher_round":
        if max(metrics["fill_w"], metrics["fill_h"]) > ROUND_MAX_DIM_RATIO:
            issues.append("内容直径 %.1f%% 超过 63%%" % (max(metrics["fill_w"], metrics["fill_h"]) * 100))
        if metrics["circle_ratio"] >= 1.0:
            issues.append("内容外接圆超出背景圆")
        if metrics["corner_alpha"] != 0:
            issues.append("圆形图标四角未透明")
        if metrics["center_alpha"] != 255:
            issues.append("圆形图标中心未铺满")
    else:
        if metrics["fill_w"] > ADAPTIVE_MAX_WIDTH_RATIO:
            issues.append("内容宽 %.1f%% 超过 62%%" % (metrics["fill_w"] * 100))
        if metrics["max_radius_ratio"] > ADAPTIVE_SAFE_CIRCLE_RATIO / 2:
            issues.append(
                "内容外接圆直径 %.1f%% 超过 61.1%%（安全区）" % (metrics["max_radius_ratio"] * 200)
            )
        if metrics["border_alpha_max"] != 0:
            issues.append("前景画布边缘存在像素")
        if metrics["corner_alpha"] != 0:
            issues.append("前景四角不透明")
    return issues


def check_adaptive_xml(res_dir):
    """校验 anydpi-v26 自适应图标引用的资源与生成结果一致

    @param res_dir - res 目录
    @returns 问题描述列表
    """
    issues = []
    expected = {"@color/ic_launcher_background", "@mipmap/ic_launcher_foreground"}
    for name in ("ic_launcher.xml", "ic_launcher_round.xml"):
        path = os.path.join(res_dir, "mipmap-anydpi-v26", name)
        with open(path, encoding="utf-8") as handle:
            text = handle.read()
        drawables = set(re.findall(r'android:drawable="([^"]+)"', text))
        if drawables != expected:
            issues.append("%s 引用资源不是 @color 背景 + @mipmap 前景" % name)
    color_path = os.path.join(res_dir, "values", "ic_launcher_background.xml")
    with open(color_path, encoding="utf-8") as handle:
        color = re.search(
            r'<color name="ic_launcher_background">(#[0-9A-Fa-f]{6})</color>', handle.read()
        )
    if not color:
        issues.append("values/ic_launcher_background.xml 缺少颜色定义")
    elif color.group(1).upper() != "#FFFFFF":
        issues.append("自适应背景 %s 与 legacy 白底不一致" % color.group(1))
    return issues


def cell_image(path, cell, overlay):
    """把图标放大到单元格并叠加参考线

    @param path - PNG 路径
    @param cell - 单元格边长
    @param overlay - legacy / round / foreground
    @returns RGB 图像
    """
    icon = Image.open(path).convert("RGBA").resize((cell, cell), Image.Resampling.LANCZOS)
    plate = Image.new("RGBA", (cell, cell), (246, 246, 248, 255))
    plate.alpha_composite(icon)

    supersample = 4
    guide = Image.new("RGBA", (cell * supersample, cell * supersample), (0, 0, 0, 0))
    draw = ImageDraw.Draw(guide)
    big = cell * supersample
    if overlay == "foreground":
        radius = big * ADAPTIVE_SAFE_CIRCLE_RATIO / 2
        draw.ellipse(
            (big / 2 - radius, big / 2 - radius, big / 2 + radius, big / 2 + radius),
            outline=(220, 30, 30, 230),
            width=supersample,
        )
        visible = big * 72 / 108
        draw.rectangle(
            (
                big / 2 - visible / 2,
                big / 2 - visible / 2,
                big / 2 + visible / 2,
                big / 2 + visible / 2,
            ),
            outline=(30, 90, 220, 200),
            width=supersample,
        )
    elif overlay == "round":
        radius = big / 2 - supersample
        draw.ellipse(
            (big / 2 - radius, big / 2 - radius, big / 2 + radius, big / 2 + radius),
            outline=(120, 120, 130, 220),
            width=supersample,
        )
    else:
        draw.rectangle((0, 0, big - 1, big - 1), outline=(120, 120, 130, 220), width=supersample)
    plate.alpha_composite(guide.resize((cell, cell), Image.Resampling.LANCZOS))
    return plate.convert("RGB")


def build_grid(res_dir, results):
    """拼一张带参考线的人工复核对照图

    @param res_dir - 图标根目录
    @param results - {(密度, 变体): 指标}
    @returns 合成图像
    """
    cell, gap, margin, label_h = 168, 14, 20, 34
    columns = len(DENSITIES)
    rows = len(VARIANTS)
    width = margin * 2 + columns * cell + (columns - 1) * gap
    height = margin * 2 + rows * (cell + label_h) + (rows - 1) * 12 + 26
    canvas = Image.new("RGB", (width, height), (255, 255, 255))
    draw = ImageDraw.Draw(canvas)
    font = ImageFont.load_default(size=13)
    big_font = ImageFont.load_default(size=15)

    draw.text(
        (margin, 8),
        "Android launcher icons - red circle = 66dp safe zone, blue box = 72dp visible area",
        fill=(40, 40, 40),
        font=big_font,
    )

    for row, variant in enumerate(VARIANTS):
        y = margin + 26 + row * (cell + label_h + 12)
        for column, (density, _size) in enumerate(DENSITIES):
            x = margin + column * (cell + gap)
            metrics = results[(density, variant)]
            path = resolve(res_dir, density, variant)
            overlay = "legacy" if variant == "ic_launcher" else variant.split("_")[-1]
            canvas.paste(cell_image(path, cell, overlay), (x, y))
            box = metrics.get("box", (0, 0))
            draw.text(
                (x, y + cell + 4),
                "%s %dpx  %dx%d" % (density, metrics["size"][0], box[0], box[1]),
                fill=(60, 60, 60),
                font=font,
            )
            offset = metrics.get("offset", (0.0, 0.0))
            draw.text(
                (x, y + cell + 18),
                "W %.1f%%  H %.1f%%  off %+.1f,%+.1f"
                % (
                    metrics.get("fill_w", 0) * 100,
                    metrics.get("fill_h", 0) * 100,
                    offset[0],
                    offset[1],
                ),
                fill=(110, 110, 120),
                font=font,
            )
    return canvas


def main():
    parser = argparse.ArgumentParser(description="校验 Android 启动图标资源")
    parser.add_argument("--dir", default=RES, help="图标资源根目录")
    parser.add_argument("--grid", default=os.path.join(OUT_DIR, "icon-check.png"), help="对照图路径")
    parser.add_argument("--report", default=None, help="文本报告输出路径")
    parser.add_argument("--no-grid", action="store_true", help="只输出数值表格")
    args = parser.parse_args()

    aspect = source_aspect()
    lines = ["source logo aspect = %.5f" % aspect, ""]
    results = {}
    total_issues = 0
    header = (
        "%-42s%8s%10s%8s%7s%8s%8s%14s%7s%7s%8s  verdict"
        % (
            "file",
            "canvas",
            "content",
            "ratio",
            "dev%",
            "fillW%",
            "fillH%",
            "offset",
            "circ%",
            "disk",
            "bytes",
        )
    )
    lines.append(header)
    lines.append("-" * len(header))

    for density, size in DENSITIES:
        for variant in VARIANTS:
            path = resolve(args.dir, density, variant)
            expected = size if variant != "ic_launcher_foreground" else size * 108 // 48
            metrics = measure(path, aspect)
            results[(density, variant)] = metrics
            issues = judge(variant, metrics, expected)
            total_issues += len(issues)
            box = metrics.get("box", (0, 0))
            offset = metrics.get("offset", (0.0, 0.0))
            name = "mipmap-%s/%s.png" % (density, variant)
            lines.append(
                "%-42s%6dpx%9s%8.4f%7.2f%8.2f%8.2f%+7.2f,%+6.2f%7.1f%7.4f%8d  %s"
                % (
                    name,
                    metrics["size"][0],
                    "%dx%d" % box,
                    metrics.get("ratio", 0),
                    metrics.get("aspect_deviation", 0) * 100,
                    metrics.get("fill_w", 0) * 100,
                    metrics.get("fill_h", 0) * 100,
                    offset[0],
                    offset[1],
                    metrics.get("circle_ratio", 0) * 100,
                    metrics.get("disk_ratio", 0),
                    metrics["bytes"],
                    "OK" if not issues else "; ".join(issues),
                )
            )

    if os.path.abspath(args.dir) == os.path.abspath(RES):
        xml_issues = check_adaptive_xml(args.dir)
        lines.append("")
        lines.append("adaptive xml: " + ("OK" if not xml_issues else "; ".join(xml_issues)))
        total_issues += len(xml_issues)

    lines.append("")
    lines.append("TOTAL ISSUES = %d" % total_issues)
    text = "\n".join(lines)
    print(text)

    if args.report:
        os.makedirs(os.path.dirname(args.report) or ".", exist_ok=True)
        with open(args.report, "w", encoding="utf-8") as handle:
            handle.write(text + "\n")

    if not args.no_grid:
        os.makedirs(os.path.dirname(args.grid) or ".", exist_ok=True)
        build_grid(args.dir, results).save(args.grid)
        print("grid written: %s" % args.grid)

    return 1 if total_issues else 0


if __name__ == "__main__":
    raise SystemExit(main())
