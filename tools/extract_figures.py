#!/usr/bin/env python3
"""Extract vector figures of selected questions from an exam PDF as small SVGs and print SQL.

  python tools/extract_figures.py exam.pdf 2026 6,11,12,13 > figures.sql   # then run it in Supabase
  python tools/extract_figures.py exam.pdf 2026 6,11 --out figures-out     # also write .svg files

Nothing exam-specific is stored here. Needs poppler (pdftotext, pdftocairo, pdftoppm) and Pillow.
Layout assumption (Po-Shen Loh printable PDFs): stem block, then the figure, then the five choice
buttons. Figures are cut out of the page SVG (only the elements inside the figure box are kept),
so they stay vector and small. questions.figure stores the raw SVG; the site shows it via <img>.
"""
import math, os, re, subprocess, sys, tempfile
import xml.etree.ElementTree as ET
import numpy as np
from PIL import Image, ImageChops

DPI, GAP = 200, 22
S = DPI / 72
NS = {'s': 'http://www.w3.org/2000/svg', 'x': 'http://www.w3.org/1999/xlink'}
ET.register_namespace('', NS['s']); ET.register_namespace('xlink', NS['x'])
XL = '{%s}href' % NS['x']


def blocks_of(img):
    ink = (np.array(img.convert('RGB')).min(axis=2) < 245).any(axis=1)
    out, start, gap = [], None, 0
    for y, r in enumerate(ink):
        if r:
            if start is None: start = y
            end, gap = y, 0
        elif start is not None:
            gap += 1
            if gap >= GAP: out.append((start, end)); start = None
    if start is not None: out.append((start, end))
    return out


def regions(pdf, tmp):
    subprocess.run(['pdftotext', '-bbox', pdf, f'{tmp}/bb.html'], check=True)
    subprocess.run(['pdftoppm', '-r', str(DPI), '-png', pdf, f'{tmp}/p'], check=True)
    pages = open(f'{tmp}/bb.html').read().split('<page ')[1:]
    pngs = sorted(f for f in os.listdir(tmp) if f.startswith('p-') and f.endswith('.png'))
    nxt, out = 1, {}
    for pi, page in enumerate(pages):
        ws = [(float(a), float(b), float(c), float(d), w) for a, b, c, d, w in re.findall(
            r'<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">(.*?)</word>', page)]
        nums = []
        for x, y, _, _, w in ws:
            if x < 80 and w == f'{nxt}.': nums.append((nxt, y)); nxt += 1
        a_pos = sorted(y for x, y, _, _, w in ws if w == 'A' and x < 100)
        bottom = max(d for _, _, _, d, _ in ws)
        sol = [y for x, y, _, _, w in ws if w.startswith('Solutions')]
        if sol: bottom = min(bottom, sol[0] - 8)
        im = Image.open(f'{tmp}/{pngs[pi]}').convert('RGB')
        for i, (num, y) in enumerate(nums):
            y2 = nums[i + 1][1] - 4 if i + 1 < len(nums) else bottom + 8
            a_y = next((ay for ay in a_pos if y <= ay < y2), None)
            out[num] = (pi + 1, im, int((y - 6) * S), int(y2 * S), None if a_y is None else int((a_y - 16) * S))
    return out


def figure_box(region):
    """Figure bounding box in PDF points (x0, y0, x1, y1), or None."""
    _, im, y1, y2, a_y = region
    q = im.crop((0, y1, im.width, y2))
    cut = (a_y - y1) if a_y else q.height
    fig = [b for b in blocks_of(q)[1:] if b[0] < cut - 5 and b[1] - b[0] >= 120]
    if not fig: return None
    top, bot = fig[0][0], min(fig[-1][1], cut - 6)
    c = q.crop((0, top, q.width, bot))
    bb = ImageChops.difference(c, Image.new('RGB', c.size, (255, 255, 255))).getbbox()
    return ((bb[0] - 6) / S, (y1 + top + bb[1] - 6) / S, (bb[2] + 6) / S, (y1 + top + bb[3] + 6) / S)


def mat(t):
    if not t: return (1, 0, 0, 1, 0, 0)
    v = [float(x) for x in re.findall(r'-?[\d.]+(?:e-?\d+)?', t)]
    return tuple(v) if t.startswith('matrix') and len(v) == 6 else (1, 0, 0, 1, v[0], v[1] if len(v) > 1 else 0)


def mul(m, n):
    a, b, c, d, e, f = m; A, B, C, D, E, F = n
    return (a * A + c * B, b * A + d * B, a * C + c * D, b * C + d * D, a * E + c * F + e, b * E + d * F + f)


def pts(el, M, out):
    t = el.get('transform')
    if t: M = mul(M, mat(t))
    tag = el.tag.split('}')[1]
    if tag == 'use':
        x, y = float(el.get('x', 0)), float(el.get('y', 0))
        out.append((M[0] * x + M[2] * y + M[4], M[1] * x + M[3] * y + M[5]))
    elif tag == 'path':
        v = [float(n) for n in re.findall(r'-?\d+\.?\d*', el.get('d', ''))]
        for x, y in zip(v[::2], v[1::2]): out.append((M[0] * x + M[2] * y + M[4], M[1] * x + M[3] * y + M[5]))
    for ch in el: pts(ch, M, out)


def rnd(s):
    return re.sub(r'-?\d+\.\d+', lambda m: ('%.2f' % float(m.group())).rstrip('0').rstrip('.'), s)


def minify(s):
    s = re.sub(r'\s+(fill-rule|clip-rule|fill-opacity|stroke-opacity|stroke-miterlimit)="(nonzero|1|10)"', '', s)
    s = re.sub(r'rgb\(0%, 0%, 0%\)', '#000', s)
    s = re.sub(r'rgb\(50\.2%, 50\.2%, 50\.2%\)', '#808080', s)
    s = re.sub(r'rgb\(100%, 100%, 100%\)', '#fff', s)
    s = re.sub(r'fill="none" stroke-width="([\d.]+)" stroke-linecap="round" stroke-linejoin="round" stroke="(#[0-9a-fA-F]+|rgb\([^)]*\))" stroke-miterlimit="10.04"',
               lambda m: 'class="s"' + ('' if m.group(1) == '1' else f' stroke-width="{m.group(1)}"') + ('' if m.group(2) == '#000' else f' stroke="{m.group(2)}"'), s)
    s = re.sub(r'rgb\(34\.51%, 32\.94%, 80%\)', '#5854cc', s)
    s = re.sub(r'rgb\(50\.2%, 50\.2%, 50\.2%\)', '#808080', s)
    s = re.sub(r'(<path fill="#000" d=")([^"]*)', lambda m: m.group(1) + re.sub(r'(\d+\.\d)\d+', r'\1', m.group(2)), s)  # 0.1pt is plenty for glyphs
    s = re.sub(r'(<svg[^>]*>)', r'\1<style>.s{fill:none;stroke:#000;stroke-linecap:round;stroke-linejoin:round}</style>', s, count=1)
    s = re.sub(r'\s*/>', '/>', s)
    s = re.sub(r'>\s+<', '><', s)
    return s.strip()


def cut_svg(svg_path, box):
    x0, y0, x1, y1 = box
    root = ET.parse(svg_path).getroot()
    defs = next(c for c in root if c.tag.endswith('defs'))
    keep, used = [], set()
    for el in root:
        if el is defs: continue
        P = []; pts(el, (1, 0, 0, 1, 0, 0), P)
        if not P: continue
        xs, ys = [p[0] for p in P], [p[1] for p in P]
        full_page = max(xs) - min(xs) > 400 and max(ys) - min(ys) > 400  # page background
        inside = x0 - 2 <= min(xs) and max(xs) <= x1 + 2 and y0 - 14 <= min(ys) and max(ys) <= y1 + 2
        if inside and not full_page: keep.append(el)
    for el in keep:
        for e in el.iter():
            if e.get(XL): used.add(e.get(XL)[1:])
            m = re.search(r'url\(#([^)]+)\)', e.get('clip-path', ''))
            if m: used.add(m.group(1))
    w, h = x1 - x0, y1 - y0
    out = ET.Element('{%s}svg' % NS['s'], {'viewBox': f'{x0:.2f} {y0:.2f} {w:.2f} {h:.2f}', 'width': f'{w:.0f}', 'height': f'{h:.0f}'})
    d2 = ET.SubElement(out, '{%s}defs' % NS['s'])
    for g in defs.iter():
        if g.get('id') in used: d2.append(g)
    for el in keep: out.append(el)
    return minify(rnd(re.sub(r'<\?xml[^>]*>\s*', '', ET.tostring(out, encoding='unicode'))))


def main():
    pdf, year, nums = sys.argv[1], int(sys.argv[2]), [int(x) for x in sys.argv[3].split(',')]
    outdir = sys.argv[sys.argv.index('--out') + 1] if '--out' in sys.argv else None
    tmp = tempfile.mkdtemp()
    reg = regions(pdf, tmp)
    assert len(reg) == 25, f'found {len(reg)} questions, expected 25'
    if outdir: os.makedirs(outdir, exist_ok=True)
    for n in nums:
        page = reg[n][0]
        box = figure_box(reg[n])
        if not box: print(f'-- Q{n}: no figure found', file=sys.stderr); continue
        subprocess.run(['pdftocairo', '-svg', '-f', str(page), '-l', str(page), pdf, f'{tmp}/pg{page}.svg'], check=True)
        svg = cut_svg(f'{tmp}/pg{page}.svg', box)
        if outdir: open(f'{outdir}/{year}_q{n}.svg', 'w').write(svg)
        assert '$figsvg$' not in svg
        print(f"update mock_exam.questions q set figure = $figsvg${svg}$figsvg$ from mock_exam.exams e "
              f"where e.id = q.exam_id and e.year = {year} and q.number = {n};")
        print(f'-- Q{n}: {len(svg) // 1024} KB', file=sys.stderr)


if __name__ == '__main__':
    main()
