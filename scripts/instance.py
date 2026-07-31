"""Pins Anybody's variable axes to a static master so outlines can be read.

opentype.js does not apply gvar deltas, so parsing the woff2 directly yields
Anybody's default master -- which is wght 100 (Thin). A Thin `o` is a hairline
ring whose counter is almost the full glyph, which is useless both as a portal
shape and as a wordmark. We instance explicitly instead.
"""

import sys
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

src, dest, wght, wdth = sys.argv[1], sys.argv[2], float(sys.argv[3]), float(sys.argv[4])

font = TTFont(src)
instancer.instantiateVariableFont(font, {"wght": wght, "wdth": wdth}, inplace=True)
font.flavor = None
font.save(dest)
print(f"instanced wght={wght} wdth={wdth} -> {dest}")
