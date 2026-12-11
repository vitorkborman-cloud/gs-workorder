"""Gera as tabelas de entrada do modelo 3D de solo (Brenntag, projeto 40404).

Fontes:
  - perfis de solo: tabela soil_descriptions do Supabase (ou um JSON exportado)
  - topografia: planilha "TOPOGRAFIA COORDENADAS.xlsx" (aba COORDENADAS OUT-2026)

Saídas (CSV, separador vírgula, decimal ponto, UTF-8):
  collar.csv      um furo por linha: X, Y, cota do solo e do tubo, profundidade, NA
  litologia.csv   intervalos: de/até em profundidade e em cota, tipo original e unidade
  pontuais.csv    leituras de PID/VOC com cota
  unidades.csv    tabela de-para tipo de solo -> unidade (editável; o script respeita)
  conferencia.csv distância entre a coordenada do perfil e a da topografia

Uso:
  python gerar_tabelas.py --xlsx "C:/.../TOPOGRAFIA COORDENADAS.xlsx" [--json perfis.json]
Sem --json, lê o Supabase com as variáveis do .env.local do app.
Só biblioteca padrão.
"""
import argparse, csv, json, math, os, re, sys, urllib.request, zipfile
import xml.etree.ElementTree as ET

AQUI = os.path.dirname(os.path.abspath(__file__))
RAIZ_APP = os.path.abspath(os.path.join(AQUI, "..", ".."))
PROJETO = "40404, Brenntag"

# ---------------------------------------------------------------- unidades
# Unidade estratigráfica (para o modelo de camadas) e classe hidráulica
# (permeabilidade relativa, para o modelo de fluxo/pluma). Regras por texto;
# o resultado vai para unidades.csv, que pode ser editado e é relido se existir.
def classificar(tipo):
    t = tipo.lower()
    if "concreto" in t:
        return "PAV", "-"
    if "aterro" in t:
        return "ATR", "media"
    if t.startswith("argila"):
        return "ARG", "baixa"
    if t.startswith("silte"):
        if "argil" in t:
            return "SIL", "baixa"
        return "SIL", "media"
    if t.startswith("areia"):
        if "muito argilosa" in t or ("argilosa" in t and "pouco" not in t):
            return "ARE", "media"
        if "siltosa" in t and "pouco" not in t:
            return "ARE", "media"
        return "ARE", "alta"
    return "IND", "-"


def carregar_unidades(tipos):
    path = os.path.join(AQUI, "unidades.csv")
    mapa = {}
    if os.path.exists(path):
        with open(path, encoding="utf-8-sig") as f:
            for r in csv.DictReader(f):
                mapa[r["tipo_original"]] = (r["unidade"], r["classe_hidraulica"])
    for t in tipos:
        mapa.setdefault(t, classificar(t))
    with open(path, "w", newline="", encoding="utf-8-sig") as f:
        w = csv.writer(f)
        w.writerow(["tipo_original", "unidade", "classe_hidraulica"])
        for t in sorted(mapa, key=lambda k: (mapa[k][0], k)):
            w.writerow([t, *mapa[t]])
    return mapa


# ---------------------------------------------------------------- leitura
def num(v):
    if v is None:
        return None
    s = str(v).strip().replace(",", ".")
    s = re.sub(r"[^0-9.\-]", "", s)
    try:
        return float(s)
    except ValueError:
        return None


def ler_topografia(xlsx):
    ns = {"m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}
    with zipfile.ZipFile(xlsx) as z:
        ss = [
            "".join(t.text or "" for t in si.iter("{%s}t" % ns["m"]))
            for si in ET.fromstring(z.read("xl/sharedStrings.xml"))
        ]
        sheet = ET.fromstring(z.read("xl/worksheets/sheet1.xml"))
    linhas = []
    for row in sheet.iter("{%s}row" % ns["m"]):
        vals = {}
        for c in row:
            v = c.find("m:v", ns)
            val = v.text if v is not None else ""
            if c.get("t") == "s":
                val = ss[int(val)]
            vals[re.sub(r"\d", "", c.get("r"))] = val
        linhas.append(vals)
    topo = {}
    for r in linhas[2:]:
        m = re.match(r"^(.*?)\((SOLO|TUBO|PROT)\)\s*$", r.get("A", "").strip())
        nome, parte = (m.group(1), m.group(2)) if m else (r.get("A", "").strip(), "SOLO")
        if not nome:
            continue
        topo.setdefault(normalizar(nome), {"nome_topo": nome})[parte] = (
            float(r["C"]), float(r["D"]), float(r["E"]))
    return topo


def normalizar(nome):
    """SD-01 / SD01 / sd 01 -> SD01 ; PM01NOVO fica PM01NOVO."""
    return re.sub(r"[\s\-_]", "", nome or "").upper()


def ler_perfis(json_path):
    if json_path:
        with open(json_path, encoding="utf-8") as f:
            return json.load(f)
    env = {}
    with open(os.path.join(RAIZ_APP, ".env.local"), encoding="utf-8") as f:
        for l in f:
            if "=" in l:
                k, v = l.split("=", 1)
                env[k.strip()] = v.strip()
    url, key = env["NEXT_PUBLIC_SUPABASE_URL"], env["NEXT_PUBLIC_SUPABASE_ANON_KEY"]
    h = {"apikey": key, "Authorization": "Bearer " + key}

    def get(path):
        req = urllib.request.Request(url + "/rest/v1/" + path, headers=h)
        with urllib.request.urlopen(req) as r:
            return json.load(r)

    proj = [p for p in get("projects?select=id,name") if p["name"] == PROJETO]
    if not proj:
        sys.exit("Projeto não encontrado: " + PROJETO)
    return get("soil_descriptions?select=*&project_id=eq." + proj[0]["id"])


# ---------------------------------------------------------------- principal
def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--xlsx", required=True)
    ap.add_argument("--json")
    ap.add_argument("--saida", default=AQUI)
    a = ap.parse_args()

    topo = ler_topografia(a.xlsx)
    perfis = ler_perfis(a.json)
    tipos = {l.get("tipo", "").strip() for p in perfis for l in (p.get("layers") or [])}
    unidades = carregar_unidades(tipos - {""})

    collar, lito, pont, conf, avisos = [], [], [], [], []
    for p in sorted(perfis, key=lambda p: (p.get("nomenclatura_poco") or p.get("nome_sondagem") or "")):
        # ponto = nomenclatura do poço quando existe; senão, o nome da sondagem
        ponto = (p.get("nomenclatura_poco") or "").strip() or (p.get("nome_sondagem") or "").strip()
        chave = normalizar(ponto)
        t = topo.get(chave)
        px, py = num(p.get("coord_x")), num(p.get("coord_y"))
        if not t or "SOLO" not in t:
            avisos.append(f"{ponto}: sem coordenada na topografia — fora do modelo")
            continue
        x, y, z_solo = t["SOLO"]
        z_tubo = t.get("TUBO", (None, None, None))[2]
        dist = math.hypot(px - x, py - y) if px and py else None
        conf.append([ponto, p.get("nome_sondagem", "").strip(), t["nome_topo"],
                     px, py, round(x, 3), round(y, 3),
                     round(dist, 2) if dist is not None else ""])

        prof = num(p.get("profundidade_total"))
        na = num(p.get("nivel_agua"))
        collar.append([ponto, round(x, 3), round(y, 3), round(z_solo, 3),
                       round(z_tubo, 3) if z_tubo else "", prof,
                       na, round(z_solo - na, 3) if na is not None else "",
                       num(p.get("secao_filtrante_topo")), num(p.get("secao_filtrante_base")),
                       "sim" if p.get("fase_livre") else "nao", p.get("data", ""),
                       (p.get("tipo_sondagem") or "").strip()])

        camadas = sorted(
            [l for l in (p.get("layers") or []) if num(l.get("de")) is not None and num(l.get("ate")) is not None],
            key=lambda l: num(l["de"]))
        fim_ant = 0.0
        for l in camadas:
            de, ate = num(l["de"]), num(l["ate"])
            if abs(de - fim_ant) > 0.005:
                avisos.append(f"{ponto}: {'lacuna' if de > fim_ant else 'sobreposição'} entre {fim_ant} e {de} m")
            fim_ant = ate
            tipo = l.get("tipo", "").strip()
            un, cl = unidades.get(tipo, ("IND", "-"))
            lito.append([ponto, de, ate, round(z_solo - de, 3), round(z_solo - ate, 3),
                         tipo, un, cl, (l.get("coloracao") or "").strip()])
            v = num(l.get("leitura_voc"))
            if v is not None:  # registros antigos: leitura dentro da camada
                pont.append([ponto, round(x, 3), round(y, 3), de, round(z_solo - de, 3), v, "camada"])
        if prof is not None and abs(fim_ant - prof) > 0.005:
            avisos.append(f"{ponto}: camadas terminam em {fim_ant} m, profundidade total {prof} m")

        for r in (p.get("voc_readings") or []):
            d, v = num(r.get("profundidade")), num(r.get("valor"))
            if d is not None and v is not None:
                pont.append([ponto, round(x, 3), round(y, 3), d, round(z_solo - d, 3), v, "leitura"])

    def grava(nome, cab, linhas):
        with open(os.path.join(a.saida, nome), "w", newline="", encoding="utf-8-sig") as f:
            w = csv.writer(f)
            w.writerow(cab)
            w.writerows(linhas)

    grava("collar.csv", ["ponto", "x", "y", "cota_solo", "cota_tubo", "prof_total",
                         "na_prof", "na_cota", "filtro_topo", "filtro_base", "fase_livre",
                         "data", "metodo"], collar)
    grava("litologia.csv", ["ponto", "de", "ate", "cota_topo", "cota_base",
                            "tipo_original", "unidade", "classe_hidraulica", "observacao"], lito)
    grava("pontuais.csv", ["ponto", "x", "y", "prof", "cota", "pid_ppm", "origem"], pont)
    grava("conferencia.csv", ["ponto", "nome_sondagem", "nome_topografia",
                              "x_perfil", "y_perfil", "x_topo", "y_topo", "dist_m"], conf)

    print(f"{len(collar)} furos, {len(lito)} intervalos, {len(pont)} leituras PID")
    for av in avisos:
        print("AVISO", av)


if __name__ == "__main__":
    main()
