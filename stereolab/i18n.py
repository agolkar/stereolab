"""Testi in due lingue, italiano e inglese.

I messaggi diretti alla pagina portano entrambe le versioni, {"it": ..., "en": ...}: sceglie il browser,
cosi' due persone possono usare la stessa Jetson in lingue diverse. Le poche scritte disegnate dentro le
immagini (un flusso e' unico per tutti) seguono la lingua dell'ultima pagina aperta.
"""
LANGS = ("it", "en")
_image_lang = "it"


def L(it, en):
    """Messaggio nelle due lingue."""
    return {"it": it, "en": en}


def of(exc):
    """Messaggio di un'eccezione: bilingue se e' nato cosi', altrimenti il suo testo in entrambe le lingue."""
    a = exc.args[0] if getattr(exc, "args", None) else None
    if isinstance(a, dict) and "it" in a and "en" in a:
        return a
    return L(str(exc), str(exc))


def join(*parts):
    """Concatena testi semplici e messaggi bilingui."""
    out = {k: "" for k in LANGS}
    for p in parts:
        for k in LANGS:
            out[k] += p[k] if isinstance(p, dict) else str(p)
    return out


def set_image_lang(lang):
    global _image_lang
    if lang in LANGS:
        _image_lang = lang


def image_lang():
    return _image_lang


def img(msg):
    """Testo da disegnare in un'immagine, nella lingua dell'ultima pagina aperta."""
    return msg[_image_lang] if isinstance(msg, dict) else msg


def meters(v, digits=2):
    """Distanza in metri con il separatore decimale della lingua delle immagini."""
    s = f"{v:.{digits}f} m"
    return s.replace(".", ",") if _image_lang == "it" else s
