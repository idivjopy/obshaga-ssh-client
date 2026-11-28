"""Compatibility entry point for the Windows icon generator."""
import subprocess
from pathlib import Path
subprocess.run(["powershell.exe", "-NoProfile", "-File", str(Path(__file__).with_suffix(".ps1"))], check=True)
