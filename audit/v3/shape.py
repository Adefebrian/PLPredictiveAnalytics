import json, sys


def sh(o, d=0, k=""):
    p = "  " * d
    if isinstance(o, dict):
        print(p + k + "{%d}" % len(o))
        if d < 4:
            for kk in list(o)[:30]:
                sh(o[kk], d + 1, kk + ": ")
    elif isinstance(o, list):
        print(p + k + "[%d]" % len(o))
        if o and d < 5:
            sh(o[0], d + 1, "")
    else:
        print(p + k + repr(o)[:160])


for f in sys.argv[1:]:
    print("=====", f)
    sh(json.load(open(f)))
