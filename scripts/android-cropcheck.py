"""打印指定区域的平均颜色与逐行亮度，用于确认截图中发白区域的真实像素值"""

import sys

from PIL import Image

path = sys.argv[1]
box = tuple(int(value) for value in sys.argv[2].split(","))
image = Image.open(path).convert("RGB")
crop = image.crop(box)
width, height = crop.size
print(f"crop={box} size={width}x{height}")
pixels = list(crop.getdata())
count = len(pixels)
mean = tuple(sum(pixel[index] for pixel in pixels) // count for index in range(3))
print(f"mean={mean}")
crop.save(".probe/crop.png")
line = box[1] + (box[3] - box[1]) // 2
row = image.crop((box[0], line, box[2], line + 1)).getdata()
row_values = list(row)
print(f"row{line} mean={tuple(sum(p[i] for p in row_values) // len(row_values) for i in range(3))}")
print(f"row{line} min={min(row_values)} max={max(row_values)}")
