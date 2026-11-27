#!/usr/bin/env python3
"""Minimal APK builder for a single-Activity WebView app (no Android SDK needed).

Writes AndroidManifest.xml (binary XML), resources.arsc (launcher icon), classes.dex
(MainActivity that shows assets/index.html in a WebView), zips with alignment, and
signs with APK Signature Scheme v2.
"""
import hashlib, io, struct, sys, zipfile, zlib, datetime, pathlib

PKG = 'com.bonbonlogic.game'
APP_LABEL = 'Bonbon Logic'
VERSION_CODE, VERSION_NAME = 1, '1.0'
MIN_SDK, TARGET_SDK = 24, 34
BG_COLOR = 0xff1d120d

# ------------------------------------------------------------------ string pools
def string_pool(strings):
    offs, data = [], b''
    for s in strings:
        offs.append(len(data))
        u = s.encode('utf-16-le')
        data += struct.pack('<H', len(s)) + u + b'\0\0'
    while len(data) % 4: data += b'\0'
    hdr = 28
    strings_start = hdr + 4 * len(strings)
    body = b''.join(struct.pack('<I', o) for o in offs) + data
    return struct.pack('<HHIIIIII', 0x0001, hdr, hdr + len(body), len(strings), 0, 0, strings_start, 0) + body

# ------------------------------------------------------------------ binary XML
NS = 'http://schemas.android.com/apk/res/android'
ATTR_IDS = {
    'theme': 0x01010000, 'label': 0x01010001, 'icon': 0x01010002, 'name': 0x01010003,
    'exported': 0x01010010, 'configChanges': 0x0101001f, 'minSdkVersion': 0x0101020c,
    'versionCode': 0x0101021b, 'versionName': 0x0101021c, 'targetSdkVersion': 0x01010270,
    'allowBackup': 0x01010280, 'hardwareAccelerated': 0x010102d3,
}
T_REF, T_STR, T_DEC, T_HEX, T_BOOL = 0x01, 0x03, 0x10, 0x11, 0x12

def manifest_tree():
    A = lambda n, t, v: (n, t, v)
    return ('manifest', [A('package', T_STR, PKG), A('versionCode', T_DEC, VERSION_CODE), A('versionName', T_STR, VERSION_NAME)], [
        ('uses-sdk', [A('minSdkVersion', T_DEC, MIN_SDK), A('targetSdkVersion', T_DEC, TARGET_SDK)], []),
        ('application', [A('theme', T_REF, 0x0103022e), A('label', T_STR, APP_LABEL), A('icon', T_REF, 0x7f010000),
                         A('allowBackup', T_BOOL, True), A('hardwareAccelerated', T_BOOL, True)], [
            ('activity', [A('name', T_STR, PKG + '.MainActivity'), A('exported', T_BOOL, True), A('configChanges', T_HEX, 0x0fb0)], [
                ('intent-filter', [], [
                    ('action', [A('name', T_STR, 'android.intent.action.MAIN')], []),
                    ('category', [A('name', T_STR, 'android.intent.category.LAUNCHER')], []),
                ]),
            ]),
        ]),
    ])

def axml(tree):
    # collect strings: resource-mapped attribute names first (in res-id order), then the rest
    attr_names, others = [], []
    def walk(n):
        tag, attrs, kids = n
        for a in attrs:
            if a[0] in ATTR_IDS and a[0] not in attr_names: attr_names.append(a[0])
        for k in kids: walk(k)
    walk(tree)
    attr_names.sort(key=lambda n: ATTR_IDS[n])
    strings = list(attr_names)
    def S(s):
        if s not in strings: strings.append(s)
        return strings.index(s)
    S('android'); S(NS)
    def walk2(n):
        tag, attrs, kids = n
        S(tag)
        for name, t, v in attrs:
            S(name)
            if t == T_STR: S(v)
        for k in kids: walk2(k)
    walk2(tree)

    out = b''
    line = [1]
    def node(typ, extra):
        hdr = struct.pack('<HHIII', typ, 16, 16 + len(extra), line[0], 0xffffffff)
        line[0] += 1
        return hdr + extra
    out += node(0x0100, struct.pack('<II', S('android'), S(NS)))
    def emit(n):
        nonlocal out
        tag, attrs, kids = n
        def key(a): return ATTR_IDS.get(a[0], 0)
        ab = b''
        for name, t, v in sorted(attrs, key=key):
            ns = S(NS) if name in ATTR_IDS else 0xffffffff
            raw = S(v) if t == T_STR else 0xffffffff
            data = S(v) if t == T_STR else (0xffffffff if (t == T_BOOL and v) else (0 if t == T_BOOL else v))
            ab += struct.pack('<IIIHBBI', ns, S(name), raw, 8, 0, t, data)
        ext = struct.pack('<IIHHHHHH', 0xffffffff, S(tag), 0x14, 0x14, len(attrs), 0, 0, 0) + ab
        out += node(0x0102, ext)
        for k in kids: emit(k)
        out += node(0x0103, struct.pack('<II', 0xffffffff, S(tag)))
    emit(tree)
    out += node(0x0101, struct.pack('<II', S('android'), S(NS)))
    pool = string_pool(strings)
    rmap_ids = [ATTR_IDS[n] for n in attr_names]
    rmap = struct.pack('<HHI', 0x0180, 8, 8 + 4 * len(rmap_ids)) + b''.join(struct.pack('<I', i) for i in rmap_ids)
    body = pool + rmap + out
    return struct.pack('<HHI', 0x0003, 8, 8 + len(body)) + body

# ------------------------------------------------------------------ resources.arsc
def arsc(icon_path):
    gpool = string_pool([icon_path])
    tpool = string_pool(['mipmap'])
    kpool = string_pool(['ic_launcher'])
    spec = struct.pack('<HHIBBHI', 0x0202, 16, 16 + 4, 1, 0, 0, 1) + struct.pack('<I', 0)
    config = struct.pack('<I', 64) + b'\0' * 60
    type_hdr_size = 8 + 1 + 1 + 2 + 4 + 4 + len(config)
    entries_start = type_hdr_size + 4
    entry = struct.pack('<HHI', 8, 0, 0) + struct.pack('<HBBI', 8, 0, T_STR, 0)
    typ = struct.pack('<HHIBBHII', 0x0201, type_hdr_size, entries_start + len(entry), 1, 0, 0, 1, entries_start) + config + struct.pack('<I', 0) + entry
    name = PKG.encode('utf-16-le').ljust(256, b'\0')
    pkg_hdr = 288
    pkg_body = tpool + kpool + spec + typ
    pkg = struct.pack('<HHII', 0x0200, pkg_hdr, pkg_hdr + len(pkg_body), 0x7f) + name + struct.pack('<IIIII', pkg_hdr, 1, pkg_hdr + len(tpool), 1, 0) + pkg_body
    body = gpool + pkg
    return struct.pack('<HHII', 0x0002, 12, 12 + len(body), 1) + body

# ------------------------------------------------------------------ dex
def uleb(n):
    out = b''
    while True:
        b = n & 0x7f; n >>= 7
        if n: out += bytes([b | 0x80])
        else: return out + bytes([b])

def mutf8(s):
    return s.encode('utf-8')  # ASCII only here

def dex():
    MAIN = 'L' + PKG.replace('.', '/') + '/MainActivity;'
    ACT, BUNDLE, VIEW, CTX = 'Landroid/app/Activity;', 'Landroid/os/Bundle;', 'Landroid/view/View;', 'Landroid/content/Context;'
    WV, WS, STR = 'Landroid/webkit/WebView;', 'Landroid/webkit/WebSettings;', 'Ljava/lang/String;'
    URL = 'file:///android_asset/index.html'
    methods = [  # (class, name, ret, params)
        (ACT, '<init>', 'V', []), (ACT, 'onCreate', 'V', [BUNDLE]), (ACT, 'setContentView', 'V', [VIEW]),
        (WV, '<init>', 'V', [CTX]), (WV, 'getSettings', WS, []), (WV, 'loadUrl', 'V', [STR]), (WV, 'setBackgroundColor', 'V', ['I']),
        (WS, 'setJavaScriptEnabled', 'V', ['Z']), (WS, 'setDomStorageEnabled', 'V', ['Z']),
        (MAIN, '<init>', 'V', []), (MAIN, 'onCreate', 'V', [BUNDLE]),
        (ACT, 'onPause', 'V', []), (ACT, 'onResume', 'V', []), (WV, 'onPause', 'V', []), (WV, 'onResume', 'V', []),
        (MAIN, 'onPause', 'V', []), (MAIN, 'onResume', 'V', []),
    ]
    FIELD = (MAIN, WV, 'wv')  # private WebView wv;
    shorty = lambda r, ps: ''.join('L' if t[0] in 'L[' else t for t in [r] + ps)
    types = sorted({t for m in methods for t in [m[0], m[2]] + m[3]} | {MAIN, ACT})
    protos_set = {(shorty(m[2], m[3]), m[2], tuple(m[3])) for m in methods}
    strings = set(types) | {m[1] for m in methods} | {p[0] for p in protos_set} | {URL, FIELD[2]}
    strings = sorted(strings, key=lambda s: s.encode('utf-16-be'))  # code-point order (ASCII here)
    sidx = {s: i for i, s in enumerate(strings)}
    types = sorted(types, key=lambda t: sidx[t])
    tidx = {t: i for i, t in enumerate(types)}
    protos = sorted(protos_set, key=lambda p: (tidx[p[1]], [tidx[x] for x in p[2]]))
    pidx = {p: i for i, p in enumerate(protos)}
    def pkey(m): return (shorty(m[2], m[3]), m[2], tuple(m[3]))
    methods = sorted(methods, key=lambda m: (tidx[m[0]], sidx[m[1]], pidx[pkey(m)]))
    midx = {(m[0], m[1]): i for i, m in enumerate(methods)}
    M = lambda c, n: midx[(c, n)]
    FI = 0  # the only field

    def u16s(*vals): return b''.join(struct.pack('<H', v & 0xffff) for v in vals)
    def invoke(op, regs, meth):
        A = len(regs); r = list(regs) + [0] * (5 - A)
        return u16s(op | ((A << 4) | r[4]) << 8, meth, r[0] | (r[1] << 4) | (r[2] << 8) | (r[3] << 12))
    # onCreate: v0 webview, v1 tmp, v2 tmp, v3 this, v4 bundle
    on_create = b''.join([
        invoke(0x6f, [3, 4], M(ACT, 'onCreate')),                 # invoke-super
        u16s(0x22 | (0 << 8), tidx[WV]),                          # new-instance v0, WebView
        invoke(0x70, [0, 3], M(WV, '<init>')),                    # invoke-direct
        invoke(0x6e, [0], M(WV, 'getSettings')),
        u16s(0x0c | (1 << 8)),                                    # move-result-object v1
        u16s(0x12 | (((1 << 4) | 2) << 8)),                       # const/4 v2, 1
        invoke(0x6e, [1, 2], M(WS, 'setJavaScriptEnabled')),
        invoke(0x6e, [1, 2], M(WS, 'setDomStorageEnabled')),
        u16s(0x14 | (2 << 8), BG_COLOR & 0xffff, BG_COLOR >> 16), # const v2, #bg
        invoke(0x6e, [0, 2], M(WV, 'setBackgroundColor')),
        u16s(0x1a | (1 << 8), sidx[URL]),                         # const-string v1, url
        invoke(0x6e, [0, 1], M(WV, 'loadUrl')),
        invoke(0x6e, [3, 0], M(ACT, 'setContentView')),
        u16s(0x5b | (((3 << 4) | 0) << 8), FI),                   # iput-object v0, p0, wv
        u16s(0x0e),                                               # return-void
    ])
    def lifecycle(name):  # v0 tmp, v1 this: super.name(); if (wv != null) wv.name();
        return b''.join([
            invoke(0x6f, [1], M(ACT, name)),                      # 0..2
            u16s(0x54 | (((1 << 4) | 0) << 8), FI),               # 3..4 iget-object v0, p0, wv
            u16s(0x38 | (0 << 8), 5),                             # 5..6 if-eqz v0, +5 -> return
            invoke(0x6e, [0], M(WV, name)),                       # 7..9
            u16s(0x0e),                                           # 10 return-void
        ])
    on_pause, on_resume = lifecycle('onPause'), lifecycle('onResume')
    init = invoke(0x70, [0], M(ACT, '<init>')) + u16s(0x0e)
    def code_item(regs, ins, outs, insns):
        return struct.pack('<HHHHII', regs, ins, outs, 0, 0, len(insns) // 2) + insns

    # layout
    off = 0x70
    string_ids_off = off; off += 4 * len(strings)
    type_ids_off = off; off += 4 * len(types)
    proto_ids_off = off; off += 12 * len(protos)
    field_ids_off = off; off += 8
    method_ids_off = off; off += 8 * len(methods)
    class_defs_off = off; off += 32
    data_off = off
    data = bytearray()
    def align(n=4):
        while (data_off + len(data)) % n: data.append(0)
    align()
    code_init_off = data_off + len(data); data += code_item(1, 1, 1, init); align()
    code_oc_off = data_off + len(data); data += code_item(5, 2, 2, on_create); align()
    code_op_off = data_off + len(data); data += code_item(2, 1, 1, on_pause); align()
    code_or_off = data_off + len(data); data += code_item(2, 1, 1, on_resume); align()
    n_code = 4
    tl_off = {}
    tl_start = data_off + len(data)
    for p in protos:
        if p[2] and p[2] not in tl_off:
            align(); tl_off[p[2]] = data_off + len(data)
            data += struct.pack('<I', len(p[2])) + b''.join(struct.pack('<H', tidx[t]) for t in p[2])
    align()
    str_start = data_off + len(data)
    str_off = []
    for s in strings:
        str_off.append(data_off + len(data))
        data += uleb(len(s)) + mutf8(s) + b'\0'
    cd_off = data_off + len(data)
    mi = M(MAIN, '<init>')
    virt = sorted([(M(MAIN, 'onCreate'), code_oc_off), (M(MAIN, 'onPause'), code_op_off), (M(MAIN, 'onResume'), code_or_off)])
    data += uleb(0) + uleb(1) + uleb(1) + uleb(len(virt))
    data += uleb(FI) + uleb(0x2)                                   # private field wv
    data += uleb(mi) + uleb(0x10001) + uleb(code_init_off)
    prev = 0
    for k, (idx, co) in enumerate(virt):
        data += uleb(idx - prev) + uleb(0x4) + uleb(co); prev = idx
    align()
    map_off = data_off + len(data)
    items = [(0x0000, 1, 0), (0x0001, len(strings), string_ids_off), (0x0002, len(types), type_ids_off),
             (0x0003, len(protos), proto_ids_off), (0x0004, 1, field_ids_off), (0x0005, len(methods), method_ids_off), (0x0006, 1, class_defs_off),
             (0x2001, n_code, code_init_off), (0x1001, len(tl_off), tl_start), (0x2002, len(strings), str_start),
             (0x2000, 1, cd_off), (0x1000, 1, map_off)]
    if not tl_off: items = [i for i in items if i[0] != 0x1001]
    data += struct.pack('<I', len(items)) + b''.join(struct.pack('<HHII', t, 0, n, o) for t, n, o in items)
    file_size = data_off + len(data)

    ids = bytearray()
    ids += b''.join(struct.pack('<I', o) for o in str_off)
    ids += b''.join(struct.pack('<I', sidx[t]) for t in types)
    for p in protos:
        ids += struct.pack('<III', sidx[p[0]], tidx[p[1]], tl_off.get(p[2], 0) if p[2] else 0)
    ids += struct.pack('<HHI', tidx[FIELD[0]], tidx[FIELD[1]], sidx[FIELD[2]])
    for m in methods:
        ids += struct.pack('<HHI', tidx[m[0]], pidx[pkey(m)], sidx[m[1]])
    ids += struct.pack('<IIIIIIII', tidx[MAIN], 0x1, tidx[ACT], 0, 0xffffffff, 0, cd_off, 0)
    assert 0x70 + len(ids) == data_off
    hdr = bytearray(b'dex\n035\0' + b'\0' * 24)
    hdr += struct.pack('<IIIIII', file_size, 0x70, 0x12345678, 0, 0, map_off)
    hdr += struct.pack('<IIIIIIIIIIIIII', len(strings), string_ids_off, len(types), type_ids_off, len(protos), proto_ids_off,
                       1, field_ids_off, len(methods), method_ids_off, 1, class_defs_off, len(data), data_off)
    assert len(hdr) == 0x70
    buf = bytearray(hdr + ids + data)
    buf[12:32] = hashlib.sha1(bytes(buf[32:])).digest()
    buf[8:12] = struct.pack('<I', zlib.adler32(bytes(buf[12:])))
    return bytes(buf)

# ------------------------------------------------------------------ zip with alignment
def build_zip(entries):
    """entries: list of (name, data, compress). Returns zip bytes; stored entries 4-byte aligned (.so would need 4096)."""
    out = io.BytesIO(); cd = b''
    dt = (0, 0x21)  # 1980-01-01 00:00
    for name, data, compress in entries:
        nb = name.encode()
        crc = zlib.crc32(data)
        if compress:
            c = zlib.compressobj(9, zlib.DEFLATED, -15); comp = c.compress(data) + c.flush(); method = 8
        else:
            comp = data; method = 0
        off = out.tell()
        extra = b''
        if method == 0:
            pad = (-(off + 30 + len(nb))) % 4
            extra = b'\0' * pad
        out.write(struct.pack('<IHHHHHIIIHH', 0x04034b50, 20, 0, method, dt[0], dt[1], crc, len(comp), len(data), len(nb), len(extra)) + nb + extra + comp)
        cd += struct.pack('<IHHHHHHIIIHHHHHII', 0x02014b50, 20, 20, 0, method, dt[0], dt[1], crc, len(comp), len(data), len(nb), 0, 0, 0, 0, 0, off) + nb
    cd_off = out.tell()
    out.write(cd)
    out.write(struct.pack('<IHHHHIIH', 0x06054b50, 0, 0, len(entries), len(entries), len(cd), cd_off, 0))
    return out.getvalue()

# ------------------------------------------------------------------ v2 signing
def sign_v2(apk, key, cert_der):
    from cryptography.hazmat.primitives import hashes, serialization
    from cryptography.hazmat.primitives.asymmetric import padding
    eocd = apk.rfind(b'PK\x05\x06')
    cd_size, cd_off = struct.unpack('<II', apk[eocd + 12:eocd + 20])
    s1, s3, s4 = apk[:cd_off], apk[cd_off:cd_off + cd_size], apk[eocd:]
    def chunks(b):
        return [b[i:i + 1048576] for i in range(0, len(b), 1048576)] or []
    digs = []
    for sec in (s1, s3, s4):
        for ch in chunks(sec):
            digs.append(hashlib.sha256(b'\xa5' + struct.pack('<I', len(ch)) + ch).digest())
    top = hashlib.sha256(b'\x5a' + struct.pack('<I', len(digs)) + b''.join(digs)).digest()
    LP = lambda b: struct.pack('<I', len(b)) + b
    ALG = 0x0103  # RSASSA-PKCS1-v1_5 with SHA2-256
    signed_data = LP(LP(struct.pack('<I', ALG) + LP(top))) + LP(LP(cert_der)) + LP(b'')
    sig = key.sign(signed_data, padding.PKCS1v15(), hashes.SHA256())
    pub = key.public_key().public_bytes(serialization.Encoding.DER, serialization.PublicFormat.SubjectPublicKeyInfo)
    signer = LP(signed_data) + LP(LP(struct.pack('<I', ALG) + LP(sig))) + LP(pub)
    value = LP(LP(signer))
    pair = struct.pack('<Q', 4 + len(value)) + struct.pack('<I', 0x7109871a) + value
    size = len(pair) + 8 + 16
    block = struct.pack('<Q', size) + pair + struct.pack('<Q', size) + b'APK Sig Block 42'
    new_eocd = bytearray(s4)
    new_eocd[16:20] = struct.pack('<I', cd_off + len(block))
    return s1 + block + s3 + bytes(new_eocd)

def load_or_make_key(path):
    from cryptography import x509
    from cryptography.x509.oid import NameOID
    from cryptography.hazmat.primitives import hashes, serialization
    from cryptography.hazmat.primitives.asymmetric import rsa
    kp, cp = path / 'signing-key.pem', path / 'signing-cert.pem'
    if kp.exists() and cp.exists():
        key = serialization.load_pem_private_key(kp.read_bytes(), None)
        cert = x509.load_pem_x509_certificate(cp.read_bytes())
    else:
        key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        name = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, 'Bonbon Logic')])
        now = datetime.datetime(2026, 1, 1, tzinfo=datetime.timezone.utc)
        cert = (x509.CertificateBuilder().subject_name(name).issuer_name(name).public_key(key.public_key())
                .serial_number(x509.random_serial_number()).not_valid_before(now)
                .not_valid_after(now + datetime.timedelta(days=365 * 30)).sign(key, hashes.SHA256()))
        kp.write_bytes(key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()))
        cp.write_bytes(cert.public_bytes(serialization.Encoding.PEM))
    return key, cert.public_bytes(serialization.Encoding.DER)

def main(html_path, icon_png, out_path, key_dir):
    html = pathlib.Path(html_path).read_bytes()
    icon = pathlib.Path(icon_png).read_bytes()
    entries = [
        ('AndroidManifest.xml', axml(manifest_tree()), True),
        ('classes.dex', dex(), True),
        ('resources.arsc', arsc('res/mipmap/ic_launcher.png'), False),
        ('res/mipmap/ic_launcher.png', icon, False),
        ('assets/index.html', html, True),
    ]
    unsigned = build_zip(entries)
    key, cert = load_or_make_key(pathlib.Path(key_dir))
    pathlib.Path(out_path).write_bytes(sign_v2(unsigned, key, cert))
    print('wrote', out_path, len(pathlib.Path(out_path).read_bytes()), 'bytes')

if __name__ == '__main__':
    main(*sys.argv[1:5])
