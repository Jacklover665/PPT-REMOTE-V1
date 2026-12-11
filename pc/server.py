"""Serveur PC pour PPT Remote : PowerPoint (COM) <-> telephone (port COM Bluetooth entrant).
Usage : python server.py [--port COM5]
Sans --port, le port Bluetooth est detecte automatiquement.
"""
import argparse, base64, json, os, sys, tempfile, time

import serial
import serial.tools.list_ports
import win32com.client

W, H = 800, 450
TMP = tempfile.mkdtemp(prefix="ppt_remote_")
HERE = os.path.dirname(os.path.abspath(sys.argv[0]))
PORT_FILE = os.path.join(HERE, "port.txt")
cache, notes_cache = {}, {}


def pick_port(arg):
    if arg:
        return arg
    if os.path.exists(PORT_FILE):
        p = open(PORT_FILE).read().strip()
        if p:
            return p
    ports = [p for p in serial.tools.list_ports.comports()
             if "bluetooth" in (p.description or "").lower() or "BTHENUM" in (p.hwid or "").upper()]
    if not ports:
        print("Aucun port COM Bluetooth trouve.")
        print("Cree un port ENTRANT : Parametres Bluetooth > Plus d'options Bluetooth > Ports COM > Ajouter > Entrant.")
        return None
    if len(ports) == 1:
        return ports[0].device
    print("Plusieurs ports Bluetooth trouves :")
    for n, p in enumerate(ports, 1):
        print(f"  {n}. {p.device} - {p.description}")
    while True:
        c = input("Numero du port ENTRANT : ").strip()
        if c.isdigit() and 1 <= int(c) <= len(ports):
            return ports[int(c) - 1].device


def get_app():
    # GetActiveObject : ne lance pas PowerPoint s'il est ferme
    try:
        return win32com.client.GetActiveObject("PowerPoint.Application")
    except Exception:
        return None


def get_state():
    app = get_app()
    if app is None:
        return None
    try:
        if app.Presentations.Count == 0:
            return None
        pres = app.ActivePresentation
        total = pres.Slides.Count
        running = app.SlideShowWindows.Count > 0
        black = False
        if running:
            view = app.SlideShowWindows(1).View
            cur = view.CurrentShowPosition
            black = view.State == 3
        else:
            cur = app.ActiveWindow.View.Slide.SlideIndex
        return {"app": app, "pres": pres, "total": total, "running": running,
                "black": black, "cur": max(1, min(int(cur), total))}
    except Exception:
        return None


def notes_of(pres, i):
    try:
        for sh in pres.Slides(i).NotesPage.Shapes:
            if sh.Type == 14 and sh.PlaceholderFormat.Type == 2:
                return sh.TextFrame.TextRange.Text
    except Exception:
        pass
    return ""


def slide_b64(pres, i):
    if i not in cache:
        path = os.path.join(TMP, f"{i}.jpg")
        pres.Slides(i).Export(path, "JPG", W, H)
        with open(path, "rb") as f:
            cache[i] = base64.b64encode(f.read()).decode()
    return cache[i]


def do_command(cmd, st):
    if not st:
        return
    app, pres, total, running, cur = st["app"], st["pres"], st["total"], st["running"], st["cur"]
    try:
        if cmd in ("next", "prev"):
            if running:
                view = app.SlideShowWindows(1).View
                view.Next() if cmd == "next" else view.Previous()
            else:
                n = min(cur + 1, total) if cmd == "next" else max(cur - 1, 1)
                app.ActiveWindow.View.GotoSlide(n)
        elif cmd == "start" and not running:
            pres.SlideShowSettings.Run()
        elif cmd == "stop" and running:
            app.SlideShowWindows(1).View.Exit()
        elif cmd == "black" and running:
            view = app.SlideShowWindows(1).View
            view.State = 1 if view.State == 3 else 3
    except Exception as e:
        print("Commande impossible :", e)


def send(ser, obj):
    ser.write((json.dumps(obj) + "\n").encode("utf-8"))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--port")
    port = pick_port(ap.parse_args().port)
    if not port:
        return
    ser, buf = None, b""
    connected, epoch, sent, last, last_key = False, 0, set(), None, None
    while True:
        if ser is None:
            try:
                ser = serial.Serial(port, 115200, timeout=0.05, write_timeout=30)
                print(f"Port {port} ouvert. Lance l'appli sur le telephone.")
            except serial.SerialException as e:
                print("Port indisponible :", e)
                time.sleep(2)
                continue
        try:
            buf += ser.read(256)
        except serial.SerialException:
            ser.close(); ser = None; connected = False
            continue

        while b"\n" in buf:
            line, buf = buf.split(b"\n", 1)
            cmd = line.decode("utf-8", "ignore").strip()
            if cmd in ("hello", "refresh"):
                epoch += 1; sent.clear(); cache.clear(); notes_cache.clear(); last = None
                if cmd == "hello":
                    connected = True
                    print("Telephone connecte")
                    try:
                        open(PORT_FILE, "w").write(port)
                    except OSError:
                        pass
            elif cmd == "bye":
                connected = False
                print("Telephone deconnecte")
            elif cmd:
                do_command(cmd, get_state())
        if not connected:
            continue

        st = get_state()
        if st is None:
            msg = {"t": "idle", "ver": epoch}
        else:
            pres, total, cur = st["pres"], st["total"], st["cur"]
            key = (pres.Name, total)
            if key != last_key:
                last_key = key
                epoch += 1; sent.clear(); cache.clear(); notes_cache.clear(); last = None
            if cur not in notes_cache:
                notes_cache[cur] = notes_of(pres, cur)
            msg = {"t": "state", "ver": epoch, "name": pres.Name, "cur": cur,
                   "next": cur + 1 if cur < total else None, "total": total,
                   "running": st["running"], "black": st["black"], "notes": notes_cache[cur]}
        sig = json.dumps(msg, sort_keys=True)
        try:
            if sig != last:
                send(ser, msg)
                last = sig
            elif st:
                for i in (msg["cur"], msg["next"]):
                    if i and i not in sent:
                        sent.add(i)  # meme en cas d'echec d'export : pas de boucle infinie
                        try:
                            send(ser, {"t": "img", "i": i, "b64": slide_b64(st["pres"], i)})
                        except (serial.SerialException, serial.SerialTimeoutException):
                            raise
                        except Exception as e:
                            print("Export impossible :", e)
                        break
        except (serial.SerialException, serial.SerialTimeoutException):
            connected = False
            print("Telephone deconnecte")
        time.sleep(0.05)


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        pass
    except Exception as e:
        print("Erreur :", e)
        input("Appuie sur Entree pour fermer...")
