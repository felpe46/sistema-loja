#!/usr/bin/env python3
"""Ativa o servidor local no systemd do usuário atual."""
from pathlib import Path
import shutil
import subprocess

project = Path(__file__).resolve().parents[1]
if (Path('/etc/systemd/system/comanda-loja.socket')).exists():
    raise SystemExit('O modo HTTPS 443 já está instalado. Use sudo systemctl restart comanda-loja.service para atualizar.')
node = shutil.which("node")
if not node:
    raise SystemExit("Instale Node.js 24 ou superior e tente novamente.")
if int(subprocess.check_output([node, "-p", "process.versions.node.split('.')[0]"], text=True)) < 24:
    raise SystemExit("O Comanda precisa do Node.js 24 ou superior.")
if not (project / "dist" / "index.html").exists():
    raise SystemExit("Execute npm install e npm run build antes de instalar o serviço.")
unit = Path.home() / ".config/systemd/user/comanda-loja.service"
unit.parent.mkdir(parents=True, exist_ok=True)

def quote(value):
    return '"' + str(value).replace("\\", "\\\\").replace('"', '\\"').replace("%", "%%").replace("$", "$$") + '"'

unit.write_text(
    "[Unit]\nDescription=Comanda - frente de loja local\nAfter=network.target\n\n"
    "[Service]\nType=simple\n"
    f"ExecStart={quote(node)} {quote(project / 'server.mjs')}\n"
    "EnvironmentFile=-%h/.config/comanda-loja.env\n"
    "Restart=on-failure\nRestartSec=3\nUMask=0077\n\n"
    "[Install]\nWantedBy=default.target\n"
)
subprocess.run(["systemctl", "--user", "daemon-reload"], check=True)
subprocess.run(["systemctl", "--user", "enable", "--now", unit.name], check=True)
