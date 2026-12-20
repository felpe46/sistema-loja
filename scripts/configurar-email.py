#!/usr/bin/env python3
"""Configura envio pelo Gmail e valida as credenciais antes de salvar."""
import argparse
import getpass
import os
from pathlib import Path
import re
import smtplib
import ssl
import tempfile


def save_settings(config, settings):
    config.parent.mkdir(parents=True, exist_ok=True)
    original = config.read_text() if config.exists() else ""
    pattern = re.compile(r"^\s*(?:export\s+)?(" + "|".join(settings) + r")\s*=")
    lines = [line for line in original.splitlines() if not pattern.match(line)]
    lines.extend(f'{key}="{value}"' for key, value in settings.items())
    temporary = None
    try:
        with tempfile.NamedTemporaryFile(mode="w", dir=config.parent, delete=False) as handle:
            temporary = Path(handle.name)
            os.chmod(temporary, 0o600)
            handle.write("\n".join(lines) + "\n")
            handle.flush()
            os.fsync(handle.fileno())
        temporary.replace(config)
    finally:
        if temporary is not None:
            temporary.unlink(missing_ok=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--email", required=True)
    args = parser.parse_args()
    email = args.email.strip().lower()
    if not re.fullmatch(r"[a-z0-9.+_-]+@gmail\.com", email):
        parser.error("Informe o endereço Gmail que enviará os códigos.")
    config = Path(os.environ.get("COMANDA_CONFIG_FILE", str(Path.home() / ".config/comanda-loja.env")))
    print(f"Configurar envio do Comanda pelo Gmail {email}", flush=True)
    print("Gere uma senha de app na conta Google usando o nome Comanda.")
    print("https://myaccount.google.com/apppasswords")
    print("A verificação em duas etapas do Google precisa estar ativa.")
    print("Cole a senha de app abaixo. A entrada ficará oculta.\n", flush=True)
    password = "".join(getpass.getpass("Senha de app do Gmail: ").split())
    if not re.fullmatch(r"[a-zA-Z0-9]{16}", password):
        raise ValueError("A senha de app deve ter 16 caracteres.")
    print("Validando conexão com o Gmail...", flush=True)
    with smtplib.SMTP_SSL("smtp.gmail.com", 465, timeout=20, context=ssl.create_default_context()) as smtp:
        smtp.login(email, password)
    save_settings(config, {
        "COMANDA_SMTP_HOST": "smtp.gmail.com",
        "COMANDA_SMTP_PORT": "465",
        "COMANDA_SMTP_USER": email,
        "COMANDA_SMTP_PASSWORD": password,
        "COMANDA_EMAIL_FROM": email,
    })
    print(f"Configuração salva em {config}.")
    print("Avise no chat que concluiu para reiniciar a API e verificar o envio.")


if __name__ == "__main__":
    os.umask(0o077)
    try:
        main()
    except (EOFError, KeyboardInterrupt):
        print("\nConfiguração cancelada.")
        raise SystemExit(1)
    except smtplib.SMTPAuthenticationError:
        print("O Gmail recusou a senha de app. Gere outra e tente novamente.")
        raise SystemExit(1)
    except (OSError, smtplib.SMTPException, ValueError):
        print("A configuração falhou. Confira a senha de app e a conexão e tente novamente.")
        raise SystemExit(1)
