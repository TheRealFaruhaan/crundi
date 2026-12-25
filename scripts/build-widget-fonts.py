"""Build the widget frame's two fonts (src/widget-runtime/fonts/).

A complex widget's frame allows only data: fonts (its CSP), so the frame
document carries Geist and Geist Mono inline. The full variable files are
140 KB together; a frame needs Latin and the two weights the design system
uses (400 and 500), which is about a third of that.

Run once when app/vendor/fonts changes, then commit the two outputs:

  python3 -m venv /tmp/fontvenv && /tmp/fontvenv/bin/pip install fonttools brotli
  /tmp/fontvenv/bin/python scripts/build-widget-fonts.py app/vendor/fonts/Geist-Variable.woff2 src/widget-runtime/fonts/Geist-Latin.woff2
  /tmp/fontvenv/bin/python scripts/build-widget-fonts.py app/vendor/fonts/GeistMono-Variable.woff2 src/widget-runtime/fonts/GeistMono-Latin.woff2
"""
import sys
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer
from fontTools import subset

# Google Fonts' "latin" range, plus the arrows, the check and the cross.
UNI = ("U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,"
       "U+2000-206F,U+20AC,U+2122,U+2190-2193,U+2212,U+2215,U+2713,U+2715,U+FEFF,U+FFFD")

src, out = sys.argv[1], sys.argv[2]
f = TTFont(src, lazy=False)
opts = subset.Options()
opts.flavor = "woff2"
opts.layout_features = ["*"]
opts.name_IDs = ["*"]
opts.name_languages = ["*"]
opts.notdef_outline = True
opts.desubroutinize = True
s = subset.Subsetter(opts)
s.populate(unicodes=subset.parse_unicodes(UNI))
s.subset(f)
# Still variable, but only from 400 to 500.
f = instancer.instantiateVariableFont(f, {"wght": (400, 500)})
f.flavor = "woff2"
f.save(out)
