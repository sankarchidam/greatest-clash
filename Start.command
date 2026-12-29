#!/bin/bash
# Double-click on a Mac to start the show.
cd "$(dirname "$0")" || exit 1
command -v python3 >/dev/null || { echo "Python 3.9 or newer is required: https://www.python.org/downloads/"; read -r; exit 1; }
python3 server.py
read -r -p "Press Return to close."
