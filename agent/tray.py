"""
AxonDesk System Tray UI (agent/tray.py).

Uses pystray + pillow when a desktop session is available, with graceful
headless fallback for Windows Server / CLI / test environments.
"""

from __future__ import annotations

import logging
import os
import subprocess
import sys
import threading
from pathlib import Path
from typing import Callable

log = logging.getLogger("axondesk-agent")

try:
    import pystray  # type: ignore
    from PIL import Image, ImageDraw  # type: ignore
except ImportError:  # pragma: no cover - headless fallback
    pystray = None  # type: ignore
    Image = None  # type: ignore
    ImageDraw = None  # type: ignore

STATUS_COLORS = {
    "connected": "#1f9d55",
    "paused": "#b7791f",
    "reconnecting": "#d64545",
    "degraded": "#d9a03f",
}


def open_config_file(config_path: Path) -> None:
    """Open config.json with the default OS editor."""
    try:
        if os.name == "nt":
            os.startfile(str(config_path))  # type: ignore[attr-defined]
        elif sys.platform == "darwin":
            subprocess.Popen(["open", str(config_path)])
        else:
            subprocess.Popen(["xdg-open", str(config_path)])
    except Exception as exc:  # noqa: BLE001
        log.warning("Unable to open config file %s: %s", config_path, exc)


def _create_icon_image(status: str):
    if Image is None or ImageDraw is None:
        return None
    color = STATUS_COLORS.get(status.lower(), STATUS_COLORS["reconnecting"])
    img = Image.new("RGBA", (64, 64), (20, 22, 27, 255))
    draw = ImageDraw.Draw(img)
    draw.rectangle([4, 4, 60, 60], outline=(79, 110, 247, 255), width=4)
    draw.rectangle([20, 20, 44, 44], fill=color)
    return img


class AgentTray:
    """Non-blocking system tray controller with graceful headless fallback."""

    def __init__(
        self,
        config_path: Path,
        on_toggle_pause: Callable[[], bool],
        on_quit: Callable[[], None],
    ) -> None:
        self.config_path = config_path
        self.on_toggle_pause = on_toggle_pause
        self.on_quit = on_quit
        self.status = "reconnecting"
        self._icon = None
        self._thread: threading.Thread | None = None

    def start(self) -> bool:
        if pystray is None or Image is None:
            log.info("System tray unavailable (pystray/pillow not installed); running headless.")
            return False
        if (
            sys.platform.startswith("linux")
            and not os.environ.get("DISPLAY")
            and not os.environ.get("WAYLAND_DISPLAY")
        ):
            log.info("System tray unavailable (no DISPLAY/WAYLAND_DISPLAY); running headless.")
            return False

        try:
            menu = pystray.Menu(
                pystray.MenuItem(lambda _item: f"Status: {self.status.title()}", None, enabled=False),
                pystray.MenuItem(
                    lambda _item: "Resume Agent" if self.status == "paused" else "Pause Agent",
                    self._handle_toggle_pause,
                ),
                pystray.MenuItem("Open config.json", self._handle_open_config),
                pystray.MenuItem("Quit", self._handle_quit),
            )
            self._icon = pystray.Icon(
                "AxonDesk",
                _create_icon_image(self.status),
                "AxonDesk Agent",
                menu,
            )
            self._thread = threading.Thread(target=self._run_safe, daemon=True)
            self._thread.start()
            return True
        except Exception as exc:  # noqa: BLE001
            log.warning("System tray disabled (headless fallback): %s", exc)
            self._icon = None
            return False

    def _run_safe(self) -> None:
        if self._icon is None:
            return
        try:
            self._icon.run()
        except Exception as exc:  # noqa: BLE001
            log.warning("System tray stopped (headless fallback): %s", exc)
            self._icon = None

    def set_status(self, status: str) -> None:
        self.status = status.lower()
        if self._icon is None:
            return
        try:
            img = _create_icon_image(self.status)
            if img is not None:
                self._icon.icon = img
            self._icon.title = f"AxonDesk Agent ({self.status.title()})"
            self._icon.update_menu()
        except Exception:
            pass

    def stop(self) -> None:
        if self._icon is not None:
            try:
                self._icon.stop()
            except Exception:
                pass
            self._icon = None

    def _handle_toggle_pause(self, _icon=None, _item=None) -> None:
        paused = self.on_toggle_pause()
        self.set_status("paused" if paused else "connected")

    def _handle_open_config(self, _icon=None, _item=None) -> None:
        open_config_file(self.config_path)

    def _handle_quit(self, _icon=None, _item=None) -> None:
        self.on_quit()
        self.stop()
