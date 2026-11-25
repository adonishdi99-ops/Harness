"""Builds the displacement map for the outro's ultra-wide "face right up to the lens" look.

An SVG feDisplacementMap moves each output pixel by (R-0.5, G-0.5) * scale. We encode a barrel
bulge centred on Kobi's face: the middle (eyes, nose, mouth) is pulled bigger, and things near the
edge (ears, hood, shoulders) get squashed and bent away, like a phone's 0.5x camera held too close.
"""
import numpy as np, sys
from PIL import Image

W, H = 540, 960            # half-res; the filter stretches it to 1080x1920 (smooth anyway)
CX, CY = 540 / 2, 700 / 2  # bulge centre = between his eyes, in map pixels
RMAX = 520                 # bulge radius in map pixels (beyond it: untouched)
A = 0.42                   # centre magnification = 1/A (~2.4x)
SCALE = 520                # must match the filter scale attribute (full-res px)

y, x = np.mgrid[0:H, 0:W].astype(np.float64)
dx, dy = x - CX, y - CY
r = np.hypot(dx, dy)
u = np.clip(r / RMAX, 0, 1)
shrink = np.where(r < RMAX, A + (1 - A) * u**2, 1.0)  # source radius = r * shrink
disp_x, disp_y = dx * (shrink - 1) * 2, dy * (shrink - 1) * 2  # full-res px
R = np.clip(disp_x / SCALE + 0.5, 0, 1) * 255
G = np.clip(disp_y / SCALE + 0.5, 0, 1) * 255
img = np.dstack([R, G, np.full_like(R, 128), np.full_like(R, 255)]).round().astype(np.uint8)
Image.fromarray(img, "RGBA").save(sys.argv[1] if len(sys.argv) > 1 else "public/_fx/fisheye.png")
print("max displacement px:", float(max(abs(disp_x).max(), abs(disp_y).max())))
