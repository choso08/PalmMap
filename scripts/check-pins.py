#!/usr/bin/env python3
"""Checks plugins/pins.json against the live servers, before an APK is built.

Each pinned host must send (or end, through the system store, on) a
certificate whose public key is one of its set's pins. A host that no longer
matches would be unreachable from the app built now, so the build stops and
says which: probe it (`sondar: tls_pins`), add the new key to the set, build.

Standard library and the `openssl` command only.
"""
import base64
import glob
import hashlib
import json
import re
import subprocess
import sys
from pathlib import Path

PINS = json.loads((Path(__file__).resolve().parent.parent / "plugins" / "pins.json").read_text())


def openssl(args, data):
    return subprocess.run(["openssl", *args], input=data, capture_output=True, timeout=60).stdout


def spki_pin(pem: str) -> str:
    key = openssl(["x509", "-pubkey", "-noout"], pem.encode())
    der = openssl(["pkey", "-pubin", "-outform", "der"], key)
    return base64.b64encode(hashlib.sha256(der).digest()).decode()


def chain_pins(host: str) -> set[str]:
    out = openssl(["s_client", "-connect", f"{host}:443", "-servername", host, "-showcerts"], b"")
    pems = re.findall(r"-----BEGIN CERTIFICATE-----.*?-----END CERTIFICATE-----", out.decode("utf-8", "replace"), re.S)
    pins = {spki_pin(p) for p in pems}
    if pems:
        # The root is not sent: the system store has it.
        issuer = openssl(["x509", "-noout", "-issuer_hash"], pems[-1].encode()).decode().strip()
        for root in glob.glob(f"/etc/ssl/certs/{issuer}.*"):
            pins.add(spki_pin(Path(root).read_text()))
    return pins


def main() -> int:
    failed = []
    for s in PINS["sets"]:
        wanted = set(s["pins"].values())
        for host in s["hosts"]:
            seen = chain_pins(host)
            if not seen:
                failed.append(f"{host}: no answer")
            elif not seen & wanted:
                failed.append(f"{host}: none of its keys is pinned ({', '.join(sorted(seen))})")
            else:
                print(f"ok  {host}")
    for f in failed:
        print(f"::error::Certificate pin: {f}")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
