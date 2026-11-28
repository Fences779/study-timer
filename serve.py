#!/usr/bin/env python3
"""本地启动「学习计时」，并打印手机可访问的局域网地址。"""

from __future__ import annotations

import argparse
import ipaddress
import locale
import re
import socket
import subprocess
import threading
import webbrowser
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
PORT_RANGE = range(4173, 4190)
VIRTUAL_HINTS = ("wsl", "vethernet", "mihomo", "vpn", "tunnel", "virtual", "loopback")
LAN_HINTS = ("wlan", "wi-fi", "wireless", "ethernet", "以太网", "无线", "局域网")


class Handler(SimpleHTTPRequestHandler):
    extensions_map = {
        **SimpleHTTPRequestHandler.extensions_map,
        ".webmanifest": "application/manifest+json",
        ".js": "text/javascript; charset=utf-8",
        ".css": "text/css; charset=utf-8",
        ".json": "application/json; charset=utf-8",
    }

    def end_headers(self) -> None:
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        super().end_headers()

    def log_message(self, fmt: str, *args) -> None:
        print("  " + (fmt % args))


def is_usable_ip(value: str) -> bool:
    try:
        address = ipaddress.ip_address(value)
    except ValueError:
        return False
    if not address.is_private or address.is_loopback or address.is_link_local:
        return False
    # 198.18.0.0/15 常被代理软件的虚拟网卡占用，不适合给手机访问
    if address in ipaddress.ip_network("198.18.0.0/15"):
        return False
    return True


def ipconfig_candidates() -> list[tuple[int, str]]:
    """从 ipconfig 里挑出真实局域网地址，尽量避开 WSL / VPN 虚拟网卡。"""
    try:
        raw = subprocess.run(
            ["ipconfig"], capture_output=True, check=False, timeout=5
        ).stdout
        encoding = locale.getpreferredencoding(False) or "utf-8"
        text = raw.decode(encoding, errors="replace")
    except (OSError, subprocess.SubprocessError):
        return []

    candidates: list[tuple[int, str]] = []
    header = ""
    for line in text.splitlines():
        stripped = line.strip()
        if not stripped:
            continue
        if re.search(r"(adapter|适配器)", stripped, re.I) and stripped.endswith(":"):
            header = stripped.lower()
            continue

        match = re.search(r"IPv4[^:]*:\s*(\d{1,3}(?:\.\d{1,3}){3})", stripped)
        if not match:
            continue
        address = match.group(1)
        if not is_usable_ip(address):
            continue

        score = 0
        if any(hint in header for hint in LAN_HINTS):
            score += 100
        if any(hint in header for hint in VIRTUAL_HINTS):
            score -= 100
        if address.startswith("192.168."):
            score += 10
        elif address.startswith("10."):
            score += 5
        candidates.append((score, address))
    return candidates


def socket_candidates() -> list[tuple[int, str]]:
    candidates: list[tuple[int, str]] = []
    try:
        for info in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET):
            address = info[4][0]
            if is_usable_ip(address):
                candidates.append((0, address))
    except OSError:
        pass

    # 最后再试一次「默认路由地址」，但 VPN 环境可能拿到虚拟网卡
    sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        sock.connect(("8.8.8.8", 80))
        address = sock.getsockname()[0]
        if is_usable_ip(address):
            candidates.append((-50, address))
    except OSError:
        pass
    finally:
        sock.close()
    return candidates


def local_ips() -> list[str]:
    ranked = ipconfig_candidates() + socket_candidates()
    seen: set[str] = set()
    ordered: list[str] = []
    for _, address in sorted(ranked, key=lambda item: item[0], reverse=True):
        if address not in seen:
            seen.add(address)
            ordered.append(address)
    return ordered or ["127.0.0.1"]


def make_server() -> tuple[ThreadingHTTPServer, int]:
    last_error: OSError | None = None
    for port in PORT_RANGE:
        try:
            server = ThreadingHTTPServer(
                ("0.0.0.0", port), partial(Handler, directory=str(BASE_DIR))
            )
            return server, port
        except OSError as error:
            last_error = error
    raise SystemExit(f"端口 {PORT_RANGE.start}-{PORT_RANGE.stop - 1} 都被占用：{last_error}")


def main() -> None:
    parser = argparse.ArgumentParser(description="启动学习计时本地服务")
    parser.add_argument("--no-browser", action="store_true", help="不自动打开浏览器")
    args = parser.parse_args()

    server, port = make_server()
    addresses = local_ips()
    local_url = f"http://localhost:{port}/"
    phone_urls = [f"http://{address}:{port}/" for address in addresses]

    print()
    print("  学习计时已启动")
    print(f"  本机打开：{local_url}")
    print(f"  手机打开：{phone_urls[0]}   （手机与电脑需在同一 Wi-Fi）")
    if len(phone_urls) > 1:
        print("  如果打不开，也可以试：")
        for url in phone_urls[1:]:
            print(f"    {url}")
    print("  按 Ctrl+C 停止")
    print()

    if not args.no_browser:
        threading.Timer(0.5, lambda: webbrowser.open(local_url)).start()

    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\n  已停止。")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
