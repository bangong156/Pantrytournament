#!/bin/bash
# Run the prebuilt app on a Mac iPhone simulator. No signing credentials needed.
set -euo pipefail
cd "$(dirname "$0")"
if ! xcrun --find simctl >/dev/null 2>&1; then
  echo 'Hãy cài và mở Xcode, sau đó chọn Xcode trong Settings → Locations → Command Line Tools.'
  exit 1
fi
if [[ ! -d App.app ]]; then
  echo 'Cần giải nén cả thư mục Giaipantry để App.app nằm cạnh tệp này.'
  exit 1
fi
device=$(xcrun simctl list devices available --json | /usr/bin/python3 -c '
import sys,json,re
phones = []
for runtime,devices in json.load(sys.stdin)["devices"].items():
    version = re.search(r"\.iOS-(\d+(?:-\d+)*)$", runtime)
    if not version: continue
    v = tuple(map(int,version.group(1).split("-")))
    if v[0] < 16: continue
    for d in devices:
        if d["name"].startswith("iPhone"):
            phones.append((d["state"] == "Booted",v,d["name"],d["udid"]))
print(max(phones)[-1] if phones else "")
')
if [[ -z "$device" ]]; then
  echo 'Hãy tải iOS Simulator trong Xcode → Settings → Components và tạo một iPhone trong Devices and Simulators.'
  exit 1
fi
echo "Đang khởi động iPhone mô phỏng…"
xcrun simctl bootstatus "$device" -b
xcrun simctl install "$device" "$PWD/App.app"
bundle=com.thepantry.tournament
if [[ "${1:-}" == "--verify" ]]; then
  data="$(xcrun simctl get_app_container "$device" "$bundle" data)"
  rm -f "$data/tmp/gp-bridge-ready"
  xcrun simctl launch --terminate-running-process "$device" "$bundle" -GPVerifyLaunch
  for attempt in {1..60}; do
    if [[ -f "$data/tmp/gp-bridge-ready" ]]; then
      echo "iPhone simulator loaded Giaipantry and contacted the Swift bridge."
      exit 0
    fi
    sleep 1
  done
  echo "No signal from the Swift bridge."
  exit 1
fi
open -a Simulator --args -CurrentDeviceUDID "$device"
xcrun simctl launch --terminate-running-process "$device" "$bundle"
echo 'Đã mở Giaipantry trong Simulator.'
