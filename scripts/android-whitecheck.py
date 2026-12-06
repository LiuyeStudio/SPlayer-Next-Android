"""分析截图里成片的近白像素区域，输出其外接矩形与平均亮度，用于定位「一片发白」的元素"""

import sys

from PIL import Image

path = sys.argv[1] if len(sys.argv) > 1 else ".probe/shot.png"
image = Image.open(path).convert("RGB")
width, height = image.size
print(f"size={width}x{height}")

pixels = image.load()
block = 8
rows = height // block
cols = width // block
grid = []
for row in range(rows):
    line = []
    for col in range(cols):
        total = 0
        count = 0
        for dy in range(block):
            for dx in range(block):
                r, g, b = pixels[col * block + dx, row * block + dy]
                total += (r + g + b) / 3
                count += 1
        line.append(total / count)
    grid.append(line)

bright = [(row, col) for row in range(rows) for col in range(cols) if grid[row][col] >= 235]
print(f"bright blocks(>=235)={len(bright)} of {rows * cols}")
dark = sum(1 for row in range(rows) for col in range(cols) if grid[row][col] < 90)
print(f"dark blocks(<90)={dark}")

if bright:
    seen = set()
    clusters = []
    for cell in bright:
        if cell in seen:
            continue
        stack = [cell]
        seen.add(cell)
        group = []
        while stack:
            row, col = stack.pop()
            group.append((row, col))
            for nrow, ncol in ((row + 1, col), (row - 1, col), (row, col + 1), (row, col - 1)):
                if (nrow, ncol) in bright and (nrow, ncol) not in seen:
                    seen.add((nrow, ncol))
                    stack.append((nrow, ncol))
        clusters.append(group)
    clusters.sort(key=len, reverse=True)
    for group in clusters[:6]:
        top = min(item[0] for item in group) * block
        bottom = (max(item[0] for item in group) + 1) * block
        left = min(item[1] for item in group) * block
        right = (max(item[1] for item in group) + 1) * block
        print(f"cluster blocks={len(group)} rect=({left},{top})-({right},{bottom})")

for point in ((width // 2, height // 3), (width // 2, height // 2), (width // 2, height - 120)):
    print(f"pixel{point}={pixels[point]}")
