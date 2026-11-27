import base64, pathlib
R = pathlib.Path(__file__).parent
fonts = ''
for fam, path, w in [('Yeseva One','fonts/fontsource-yeseva-one-5.3.0/package/files/yeseva-one-latin-400-normal.woff2',400),
                     ('Figtree','fonts/fontsource-figtree-5.3.0/package/files/figtree-latin-400-normal.woff2',400),
                     ('Figtree','fonts/fontsource-figtree-5.3.0/package/files/figtree-latin-600-normal.woff2',600),
                     ('Figtree','fonts/fontsource-figtree-5.3.0/package/files/figtree-latin-700-normal.woff2',700)]:
    b = base64.b64encode((R/path).read_bytes()).decode()
    fonts += f'@font-face{{font-family:"{fam}";font-weight:{w};font-style:normal;font-display:swap;src:url(data:font/woff2;base64,{b}) format("woff2")}}\n'
head = (R/'src/head.html').read_text().replace('/*FONTS*/', fonts)
body = (R/'src/body.html').read_text().replace('/*ENGINE*/', (R/'src/engine.js').read_text()).replace('/*AUDIO*/', (R/'src/audio.js').read_text())
out = R/'dist'; out.mkdir(exist_ok=True)
(out/'artifact.html').write_text(head + body)
full = ('<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n'
        '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, user-scalable=no">\n'
        '<style>:root{padding-top:env(safe-area-inset-top,0px);padding-bottom:env(safe-area-inset-bottom,0px)}[hidden]{display:none!important}</style>\n'
        + head + '</head>\n<body>\n' + body + '</body>\n</html>\n')
(out/'index.html').write_text(full)
print(len(full))
