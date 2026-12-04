# OCTANOID plates + face.
# Band outer edge: r(theta) = Rm + A*cos(N*theta); peaks (arm exits) at 0, 45, 90 ... deg, arm 1 on +X.
# The plates are that outline offset inward by WALL + PLATE_CLEAR, so they drop into the printed
# band's top/bottom rabbet and sit on a LEDGE, screwed down at the 8 valleys (M2.5 heat-set inserts).
#
# Run: Utilities > Scripts and Add-Ins > + (add from folder) > Run.
# First run creates user parameters (group OCTANOID). Edit them in Modify > Change Parameters,
# then run again: it makes fresh sketches (old ones stay; delete them). Lock sizes before extruding.
#
# Sketches drawn on XY:
#   OUTLINE  band outer edge (reference for the print)
#   PLATE    plate outer edge + 8 screw holes          -> extrude PLATE_T = TOP and BOTTOM plates
#   FACE     eyes, pupils, sine mouth slot (TOP only)  -> cut through or pocket
import adsk.core, adsk.fusion, math, traceback

PARAMS = [  # name, default, unit, comment
    ('R_PEAK',      '113 mm', 'mm',  'center to arm-exit peak, band outer'),
    ('R_VALLEY',    '62 mm',  'mm',  'center to valley, band outer'),
    ('N_LOBES',     '8',      '',    'arms'),
    ('WALL',        '3 mm',   'mm',  'printed band wall at the plate rabbet'),
    ('PLATE_CLEAR', '0.3 mm', 'mm',  'gap between plate edge and band'),
    ('PLATE_T',     '3 mm',   'mm',  'plate thickness (3 mm alu or acrylic)'),
    ('LEDGE',       '6 mm',   'mm',  'band ledge the plate sits on'),
    ('SCREW_D',     '2.7 mm', 'mm',  'M2.5 clearance'),
    ('FACE_ROT',    '0 deg',  'deg', 'rotate the whole face'),
    ('EYE_D',       '30 mm',  'mm',  ''),
    ('EYE_SPACING', '56 mm',  'mm',  'center to center'),
    ('EYE_Y',       '14 mm',  'mm',  ''),
    ('PUPIL_D',     '11 mm',  'mm',  ''),
    ('PUPIL_SHIFT', '6 mm',   'mm',  'toward the middle = cross-eyed derp; 0 = centered'),
    ('PUPIL_DROP',  '3 mm',   'mm',  'pupils sit low'),
    ('MOUTH_W',     '56 mm',  'mm',  ''),
    ('MOUTH_Y',     '-24 mm', 'mm',  ''),
    ('MOUTH_AMP',   '3 mm',   'mm',  'sine amplitude'),
    ('MOUTH_CYC',   '2.5',    '',    'sine cycles across the mouth'),
    ('MOUTH_SLOT',  '4 mm',   'mm',  'slot width'),
    ('MOUTH_TILT',  '4 deg',  'deg', 'derp tilt'),
]
PTS_PER_LOBE = 24
P3 = adsk.core.Point3D.create


def lobe_points(rp, rv, n, inset):
    """Closed lobed curve, offset inward by `inset` along the true normal."""
    rm, a = (rp + rv) / 2.0, (rp - rv) / 2.0
    pts = []
    total = n * PTS_PER_LOBE
    for i in range(total):
        t = 2.0 * math.pi * i / total
        r = rm + a * math.cos(n * t)
        dr = -a * n * math.sin(n * t)
        x, y = r * math.cos(t), r * math.sin(t)
        tx, ty = dr * math.cos(t) - r * math.sin(t), dr * math.sin(t) + r * math.cos(t)
        L = math.hypot(tx, ty)
        nx, ny = ty / L, -tx / L          # outward normal (CCW curve)
        pts.append((x - inset * nx, y - inset * ny))
    return pts


def closed_spline(sk, pts):
    oc = adsk.core.ObjectCollection.create()
    for x, y in pts:
        oc.add(P3(x, y, 0))
    s = sk.sketchCurves.sketchFittedSplines.add(oc)
    s.isClosed = True
    return s


def rot(x, y, ang):
    c, s = math.cos(ang), math.sin(ang)
    return x * c - y * s, x * s + y * c


def mouth_points(w, y0, amp, cyc, slot, tilt):
    """Closed outline of a constant-width slot along y = y0 + amp*sin(k x), round ends."""
    k = 2.0 * math.pi * cyc / w
    h = slot / 2.0
    N = 80
    xs = [-w / 2.0 + w * i / N for i in range(N + 1)]

    def c(x):
        return x, y0 + amp * math.sin(k * x)

    def nrm(x):
        d = amp * k * math.cos(k * x)
        L = math.hypot(1.0, d)
        return -d / L, 1.0 / L

    up = [(c(x)[0] + h * nrm(x)[0], c(x)[1] + h * nrm(x)[1]) for x in xs]
    dn = [(c(x)[0] - h * nrm(x)[0], c(x)[1] - h * nrm(x)[1]) for x in reversed(xs)]

    def cap(x, start_ang):  # semicircle from upper side round the end to lower side
        cx, cy = c(x)
        nx, ny = nrm(x)
        base = math.atan2(ny, nx)
        return [(cx + h * math.cos(base + start_ang * j / 8.0 * math.pi),
                 cy + h * math.sin(base + start_ang * j / 8.0 * math.pi)) for j in range(1, 8)]

    pts = up + cap(xs[-1], -1) + dn + cap(xs[0], -1)
    return [rot(x, y, tilt) for x, y in pts]


def run(context):
    app = adsk.core.Application.get()
    ui = app.userInterface
    try:
        des = adsk.fusion.Design.cast(app.activeProduct)
        ups = des.userParameters
        for name, val, unit, cmt in PARAMS:
            if ups.itemByName(name) is None:
                ups.add(name, adsk.core.ValueInput.createByString(val), unit, cmt)
        v = lambda n: ups.itemByName(n).value   # cm / rad

        rp, rv, n = v('R_PEAK'), v('R_VALLEY'), int(round(v('N_LOBES')))
        plate_inset = v('WALL') + v('PLATE_CLEAR')
        root = des.rootComponent
        xy = root.xYConstructionPlane

        sk = root.sketches.add(xy); sk.name = 'OUTLINE'
        closed_spline(sk, lobe_points(rp, rv, n, 0.0))

        sk = root.sketches.add(xy); sk.name = 'PLATE'
        closed_spline(sk, lobe_points(rp, rv, n, plate_inset))
        # screws on the ledge at each valley, centered in the ledge
        r_valley_plate = rv - plate_inset
        r_screw = r_valley_plate - (v('WALL') + v('LEDGE')) / 2.0 + v('WALL') / 2.0 - v('PLATE_CLEAR')
        r_screw = r_valley_plate - v('LEDGE') / 2.0
        for i in range(n):
            t = (i + 0.5) * 2.0 * math.pi / n
            sk.sketchCurves.sketchCircles.addByCenterRadius(
                P3(r_screw * math.cos(t), r_screw * math.sin(t), 0), v('SCREW_D') / 2.0)

        sk = root.sketches.add(xy); sk.name = 'FACE'
        fr = v('FACE_ROT')
        circ = sk.sketchCurves.sketchCircles
        for side in (-1, 1):
            ex, ey = side * v('EYE_SPACING') / 2.0, v('EYE_Y')
            px, py = ex - side * v('PUPIL_SHIFT'), ey - v('PUPIL_DROP')
            x, y = rot(ex, ey, fr); circ.addByCenterRadius(P3(x, y, 0), v('EYE_D') / 2.0)
            x, y = rot(px, py, fr); circ.addByCenterRadius(P3(x, y, 0), v('PUPIL_D') / 2.0)
        mp = mouth_points(v('MOUTH_W'), v('MOUTH_Y'), v('MOUTH_AMP'), v('MOUTH_CYC'),
                          v('MOUTH_SLOT'), v('MOUTH_TILT'))
        closed_spline(sk, [rot(x, y, fr) for x, y in mp])

        ui.messageBox('OCTANOID: OUTLINE, PLATE, FACE drawn.\n'
                      'Plate: %.1f mm peaks / %.1f mm valleys, screws at r=%.1f mm.'
                      % ((rp - plate_inset) * 20, (rv - plate_inset) * 20, r_screw * 10))
    except:
        ui.messageBox('Failed:\n{}'.format(traceback.format_exc()))
